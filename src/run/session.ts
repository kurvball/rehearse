import { mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { infoOf, overlay, topOf } from '../git/index.ts';
import { toPosix, refOf, type Scenario } from '../scenarios/index.ts';
import { RehearseError, errorText } from '../errors.ts';
import {
  broken,
  runnerOf,
  type KindRunner,
  type Ran,
  type SignedInAgain,
  type StandinUse,
} from '../kinds/index.ts';
import { knowKeys, withoutKeysDeep } from '../keys/index.ts';
import { fill, upOrder, withWhatTheyName, type Kind, type Manifest } from '../manifest/index.ts';
import { signIn } from '../people/index.ts';
import { rootsOf, type Copies } from '../repositories/index.ts';
import {
  stateDir,
  bringDown,
  bringUp,
  handoverSettled,
  inUse,
  liveServices,
  makeRoom,
  release,
  standinsFor,
  upFromAnotherCopy,
  type Running,
} from '../services/index.ts';
import { VERSION } from '../version.ts';
import { applyWorld, chainOf } from '../worlds/index.ts';

export { applyWorld };
import { cacheKeyOf, groupsOf } from './cache.ts';
import { commitsOf, dirtyAnywhere, withCopies, type CheckoutInfo, type Observation } from './observation.ts';
import { inTurn, slotsFor, unitsOf, type Slots, type Unit } from './parallel.ts';
import { baseVars } from './vars.ts';

export interface SessionOptions {
  world: string | null;
  as: string | null;
  real: ReadonlySet<string>;
  keepUp: boolean;
  progress: (line: string) => void;
  ref: string | null;
  groups?: ReadonlyMap<string, string>;
  parallel?: number;
  copies?: Copies;
}

export interface NotRun {
  scenario: Scenario;
  step: string;
  says: string;
}

export interface SideRun {
  checkout: CheckoutInfo;
  observations: Map<string, Observation>;
  broke: { step: string; says: string } | null;
  notRun: NotRun[];
}

const worldOf = (s: Scenario, o: SessionOptions) => o.world ?? s.world;
const personOf = (s: Scenario, o: SessionOptions) => o.as ?? s.person;

export function standinUses(
  m: Manifest,
  services: readonly string[],
  real: ReadonlySet<string>,
): StandinUse[] {
  const seen = new Map<string, StandinUse>();
  for (const svc of services)
    for (const { standin, real: isReal } of standinsFor(m, svc, real))
      seen.set(standin.name, {
        name: standin.name,
        replaces: standin.replaces,
        by: standin.by,
        fidelity: standin.fidelity,
        real: isReal,
      });
  return [...seen.values()];
}

function everyServiceWhenTheWorldAdds(m: Manifest, world: string | null): string[] {
  if (!world) return [];
  return chainOf(m, world).some((w) => w.add) ? Object.keys(m.services) : [];
}

const asItReallyIs = (dir: string): string => {
  try {
    return realpathSync(dir);
  } catch {
    return dir;
  }
};

const wholeFolder = (dir: string): RegExp =>
  new RegExp(`${dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w|[.-]\\w)`, 'g');

export function placedIn<T>(value: T, folders: readonly [string, string][]): T {
  const asGivenAndAsTheyReallyAre = folders.flatMap(([dir, name]) => [
    [dir, name] as const,
    [asItReallyIs(dir), name] as const,
  ]);
  const longestFirst = [...new Map(asGivenAndAsTheyReallyAre)]
    .filter(([dir]) => dir.length > 1)
    .sort(([a], [b]) => b.length - a.length)
    .map(([dir, name]) => [wholeFolder(dir), name] as const);
  const walk = (v: unknown): unknown =>
    typeof v === 'string'
      ? longestFirst.reduce((text, [dir, name]) => text.replace(dir, name), v)
      : Array.isArray(v)
        ? v.map(walk)
        : v && typeof v === 'object'
          ? Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, walk(x)]))
          : v;
  return walk(value) as T;
}

function manifestFolderAsOnBothSides(m: Manifest): string {
  const home = path.resolve(m.checkout ?? topOf(m.dir) ?? m.dir);
  const inside = path.relative(home, path.resolve(m.dir));
  if (inside.startsWith('..') || path.isAbsolute(inside)) return '{{manifest}}';
  return inside ? `{{checkout}}/${toPosix(inside)}` : '{{checkout}}';
}

interface SideScope {
  m: Manifest;
  checkout: string;
  o: SessionOptions;
  info: CheckoutInfo;
  groups: ReadonlyMap<string, string>;
  keepDir: string;
  placed<T>(v: T): T;
}

type LeftOut = NotRun & { byItsRunner: boolean };

interface GroupRun {
  observations: Map<string, Observation>;
  notRun: LeftOut[];
  broke: { step: string; says: string; bringingUp: string | null } | null;
}

interface WorldPlan {
  world: string | null;
  group: Scenario[];
  runners: Map<Kind, KindRunner>;
  needed: Set<string>;
  servicesOf(s: Scenario): string[];
}

async function planOf(m: Manifest, world: string | null, group: Scenario[]): Promise<WorldPlan> {
  const runners = new Map<Kind, KindRunner>();
  for (const s of group) if (!runners.has(s.kind)) runners.set(s.kind, await runnerOf(s.kind));
  const forEveryScenario = [
    ...everyServiceWhenTheWorldAdds(m, world),
    ...(m.signIn?.service ? [m.signIn.service] : []),
  ];
  const needed = new Set<string>(
    withWhatTheyName(m, [
      ...group.flatMap((s) => runners.get(s.kind)!.services(s, m)),
      ...everyServiceWhenTheWorldAdds(m, world),
      ...(m.signIn?.service ? [m.signIn.service] : []),
    ]),
  );
  return {
    world,
    group,
    runners,
    needed,
    servicesOf: (s) => {
      const own = [...new Set([...runners.get(s.kind)!.services(s, m), ...forEveryScenario])];
      return [...own, ...withWhatTheyName(m, own).filter((name) => !own.includes(name))];
    },
  };
}

function undeclaredIn(m: Manifest, needed: ReadonlySet<string>): { step: string; says: string } | null {
  const undeclared = [...needed].filter((name) => !m.services[name]);
  return undeclared.length
    ? {
        step: 'up',
        says: `It needs the service ${undeclared.join(', ')}, which the manifest doesn't declare.`,
      }
    : null;
}

function leftUpOtherwise(
  scope: SideScope,
  world: string | null,
  leftUp: readonly Running[],
): { step: string; says: string } | null {
  const other = leftUp.find((r) => (r.world ?? null) !== world);
  if (other)
    return {
      step: 'world',
      says: `${other.name} is already up in ${scope.checkout} with ${other.world ? `the world ${other.world}` : 'no world Rehearse built'}, not ${world ?? 'no world'}: run with --world ${other.world ?? '…'}, or stop it with \`rehearse down\`.`,
    };
  const roots = rootsOf(scope.o.copies);
  const fromAnotherCopy = leftUp.map((r) => upFromAnotherCopy(scope.m, r, roots)).find(Boolean);
  return fromAnotherCopy ? { step: 'up', says: fromAnotherCopy } : null;
}

const everyOneOf = (group: readonly Scenario[], why: { step: string; says: string }): LeftOut[] =>
  group.map((s) => ({ scenario: s, ...why, byItsRunner: false }));

async function runGroup(
  side: SideScope,
  world: string | null,
  group: readonly Scenario[],
  runners: ReadonlyMap<Kind, KindRunner>,
  needed: ReadonlySet<string>,
  upAlready: Running[],
  rehearseCanVouchForTheirState: boolean,
): Promise<GroupRun> {
  const { m, checkout, o } = side;
  const out: GroupRun = { observations: new Map(), notRun: [], broke: null };
  const started: Running[] = [];
  let running = upAlready;
  for (const r of upAlready)
    if (needed.has(r.name) && m.services[r.name]) await knowKeys(m, m.services[r.name]!);
  const vars = () => baseVars(m, checkout, running);
  let bringingUp: string | null = null;
  try {
    const fresh = [...needed].filter((name) => !running.some((r) => r.name === name));
    if (fresh.length) await makeRoom(m, checkout, o.progress);
    if (world && fresh.length) await applyWorld(m, world, 'before', checkout, vars());
    for (const name of upOrder(m).filter((n) => fresh.includes(n))) {
      bringingUp = name;
      const r = await bringUp(m, m.services[name]!, checkout, {
        world,
        real: o.real,
        vars: vars(),
        roots: rootsOf(o.copies),
        progress: o.progress,
      });
      started.push(r);
      running = [...running, r];
    }
  } catch (error) {
    for (const r of started.toReversed()) await bringDown(m, r, o.progress);
    out.broke = {
      step: error instanceof RehearseError && error.code === 'world' ? 'world' : 'up',
      says: errorText(error),
      bringingUp,
    };
    return out;
  }
  try {
    if (world && started.length) await applyWorld(m, world, 'add', checkout, vars());
    const someoneSignsIn = Boolean(m.signIn) || Object.values(m.people).some((p) => p.token);
    const signedIn = async (): Promise<SignedInAgain> => {
      if (!someoneSignsIn) return { tokens: {}, variables: {} };
      const v = vars();
      const signed = await signIn(m, {
        cwd: checkout,
        env: {},
        fill: (t) => fill(t, { ...v, ...(world && { world }) }),
      });
      return { tokens: signed.tokens, variables: signed.variables };
    };
    let people = await signedIn();
    const variables = () => ({ ...vars(), ...people.variables, ...(world && { world }) });
    const signInAgain = async (): Promise<SignedInAgain> => {
      people = await signedIn();
      return { tokens: people.tokens, variables: variables() };
    };
    const broughtUpAndUnused = new Set(started.map((r) => r.name));
    for (const [kind, runner] of runners) {
      const these = group.filter((s) => s.kind === kind);
      const begun = Date.now();
      let ran: Map<string, Ran>;
      try {
        ran = await runner.run(these, {
          manifest: m,
          checkout,
          world,
          as: o.as,
          tokens: people.tokens,
          variables: variables(),
          running,
          broughtUpAndUnused: new Set(broughtUpAndUnused),
          signInAgain,
          keep: side.keepDir,
          progress: o.progress,
        });
      } catch (error) {
        ran = new Map(these.map((s) => [s.id, broken('runner', errorText(error))]));
      }
      for (const s of these) for (const name of runner.services(s, m)) broughtUpAndUnused.delete(name);
      const ms = Math.round((Date.now() - begun) / Math.max(1, these.length));
      for (const s of these) {
        const r = withoutKeysDeep(ran.get(s.id));
        if (!r) continue;
        if (
          r.broke &&
          ['world', 'signIn', 'runner', 'driver', 'up'].includes(r.broke.step) &&
          r.observed === null
        ) {
          out.notRun.push({ scenario: s, step: r.broke.step, says: r.broke.says, byItsRunner: true });
          continue;
        }
        const services = runner.services(s, m);
        const person = personOf(s, o);
        out.observations.set(s.id, {
          v: 1,
          ok: r.ok,
          scenario: refOf(s),
          checkout: side.info,
          world,
          person,
          standins: standinUses(m, services, o.real),
          failures: side.placed(r.failures),
          broke: side.placed(r.broke),
          observed: side.placed(r.observed),
          artifacts: r.artifacts,
          ms,
          at: new Date().toISOString(),
          rehearse: VERSION,
          runner: runner.version,
          cacheKey:
            side.info.commit && !dirtyAnywhere(side.info) && rehearseCanVouchForTheirState
              ? cacheKeyOf({
                  group: side.groups.get(s.id) ?? null,
                  commit: side.info.commit,
                  copies: commitsOf(side.info),
                  scenario: s,
                  world,
                  person,
                  real: [...o.real],
                  runner,
                  manifest: m,
                })
              : null,
          cached: false,
        });
      }
    }
  } catch (error) {
    out.notRun.push(
      ...everyOneOf(group, {
        step:
          error instanceof RehearseError && error.code === 'sign_in'
            ? 'signIn'
            : error instanceof RehearseError && error.code === 'world'
              ? 'world'
              : 'runner',
        says: errorText(error),
      }),
    );
  } finally {
    if (o.keepUp) {
      await Promise.all(
        started.filter((r) => m.services[r.name]?.drive || m.services[r.name]?.attach).map(handoverSettled),
      );
      for (const r of started) release(r);
    } else for (const r of started.toReversed()) await bringDown(m, r, o.progress);
  }
  return out;
}

const asNotRun = ({ byItsRunner: _byItsRunner, ...n }: LeftOut): NotRun => n;

function takeIn(side: SideRun, ran: GroupRun): void {
  for (const [id, ob] of ran.observations) side.observations.set(id, ob);
  side.notRun.push(...ran.notRun.map(asNotRun));
}

async function oneWorldAfterAnother(
  scope: SideScope,
  worlds: ReadonlyMap<string | null, Scenario[]>,
  side: SideRun,
): Promise<SideRun> {
  const { m, checkout } = scope;
  for (const [world, group] of worlds) {
    const plan = await planOf(m, world, group);
    const undeclared = undeclaredIn(m, plan.needed);
    if (undeclared) {
      side.notRun.push(...everyOneOf(group, undeclared).map(asNotRun));
      continue;
    }
    const running = await liveServices(m, checkout);
    const leftUp = running.filter((r) => plan.needed.has(r.name));
    const elsewhere = leftUpOtherwise(scope, world, leftUp);
    if (elsewhere) {
      side.notRun.push(...everyOneOf(group, elsewhere).map(asNotRun));
      continue;
    }
    const ran = await runGroup(scope, world, group, plan.runners, plan.needed, running, leftUp.length === 0);
    if (ran.broke) {
      side.broke = { step: ran.broke.step, says: ran.broke.says };
      return side;
    }
    takeIn(side, ran);
  }
  return side;
}

function inTheOrderOneAfterAnotherWouldGive(plan: WorldPlan, ran: GroupRun[]): GroupRun {
  const kinds = [...plan.runners.keys()];
  const at = new Map(plan.group.map((s, i) => [s.id, i]));
  const rank = (s: Scenario, byItsRunner: boolean): number[] =>
    byItsRunner ? [0, kinds.indexOf(s.kind), at.get(s.id) ?? 0] : [1, 0, at.get(s.id) ?? 0];
  const byRank = (a: number[], b: number[]): number => {
    for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return a[i]! - b[i]!;
    return 0;
  };
  const observations = ran
    .flatMap((r) => [...r.observations])
    .sort(([a], [b]) => byRank(rank(plan.group[at.get(a)!]!, true), rank(plan.group[at.get(b)!]!, true)));
  const notRun = ran
    .flatMap((r) => r.notRun)
    .sort((a, b) => byRank(rank(a.scenario, a.byItsRunner), rank(b.scenario, b.byItsRunner)));
  return { observations: new Map(observations), notRun, broke: null };
}

function brokeFirstOneAfterAnother(m: Manifest, ran: GroupRun[]): GroupRun['broke'] {
  const order = Object.keys(m.services);
  const broke = ran.flatMap((r) => (r.broke ? [r.broke] : []));
  const at = (b: NonNullable<GroupRun['broke']>) =>
    b.bringingUp === null ? -1 : order.indexOf(b.bringingUp);
  return broke.sort((a, b) => at(a) - at(b))[0] ?? null;
}

async function inTurns(
  scope: SideScope,
  worlds: ReadonlyMap<string | null, Scenario[]>,
  side: SideRun,
  slots: Slots,
): Promise<SideRun> {
  const { m, checkout } = scope;
  const upAtFirst = await liveServices(m, checkout);
  const upAtFirstNames = new Set(upAtFirst.map((r) => r.name));
  const planned: ({ refused: LeftOut[] } | { plan: WorldPlan; units: Unit[] })[] = [];
  const units: Unit[] = [];
  for (const [world, group] of worlds) {
    const plan = await planOf(m, world, group);
    const leftUp = upAtFirst.filter((r) => plan.needed.has(r.name));
    const refused = undeclaredIn(m, plan.needed) ?? leftUpOtherwise(scope, world, leftUp);
    if (refused) {
      planned.push({ refused: everyOneOf(group, refused) });
      continue;
    }
    const these = unitsOf(m, { ...plan, at: planned.length, vouched: leftUp.length === 0 });
    planned.push({ plan, units: these });
    units.push(...these);
  }
  let firstWorldThatBroke = Infinity;
  const results = await inTurn(
    units,
    slots,
    async (u) => {
      const running = (await liveServices(m, checkout)).filter(
        (r) => u.needed.has(r.name) || upAtFirstNames.has(r.name),
      );
      const ran = await runGroup(scope, u.world, u.members, u.runners, u.needed, running, u.vouched);
      if (ran.broke) firstWorldThatBroke = Math.min(firstWorldThatBroke, u.at);
      return ran;
    },
    (u) => u.at >= firstWorldThatBroke,
  );
  for (const p of planned) {
    if ('refused' in p) {
      side.notRun.push(...p.refused.map(asNotRun));
      continue;
    }
    const ran = p.units.flatMap((u) => results[units.indexOf(u)] ?? []);
    const broke = brokeFirstOneAfterAnother(m, ran);
    if (broke) {
      side.broke = { step: broke.step, says: broke.says };
      return side;
    }
    takeIn(side, inTheOrderOneAfterAnotherWouldGive(p.plan, ran));
  }
  return side;
}

export function runSide(
  m: Manifest,
  checkout: string,
  scenarios: readonly Scenario[],
  o: SessionOptions,
): Promise<SideRun> {
  return runSideSharing(m, checkout, scenarios, o, slotsFor(o.parallel ?? 1));
}

export function runSideSharing(
  m: Manifest,
  checkout: string,
  scenarios: readonly Scenario[],
  o: SessionOptions,
  slots: Slots,
): Promise<SideRun> {
  return inUse(checkout, async () => {
    const side: SideRun = {
      checkout: withCopies(infoOf(m, checkout, o.ref), o.copies),
      observations: new Map(),
      broke: null,
      notRun: [],
    };
    if (scenarios.length === 0) return side;
    try {
      overlay(m, checkout);
    } catch (error) {
      side.broke = { step: 'overlay', says: errorText(error) };
      return side;
    }
    side.checkout = withCopies(infoOf(m, checkout, o.ref), o.copies);
    const manifestAs = manifestFolderAsOnBothSides(m);
    const keepDir = path.join(
      stateDir(m.dir),
      'runs',
      `${Date.now().toString(36)}-${path.basename(checkout)}`,
    );
    mkdirSync(keepDir, { recursive: true });
    const scope: SideScope = {
      m,
      checkout,
      o,
      info: side.checkout,
      groups: o.groups ?? (await groupsOf(m, scenarios, o.world)),
      keepDir,
      placed: (v) =>
        placedIn(v, [
          [path.resolve(checkout), '{{checkout}}'],
          [path.resolve(m.dir), manifestAs],
          ...Object.entries(o.copies ?? {}).map(([name, c]): [string, string] => [
            path.resolve(c.path),
            `{{${name}_checkout}}`,
          ]),
        ]),
    };
    const worlds = new Map<string | null, Scenario[]>();
    for (const s of scenarios) worlds.set(worldOf(s, o), [...(worlds.get(worldOf(s, o)) ?? []), s]);
    return (o.parallel ?? 1) > 1 && !o.keepUp
      ? inTurns(scope, worlds, side, slots)
      : oneWorldAfterAnother(scope, worlds, side);
  });
}
