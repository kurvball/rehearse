import { mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { infoOf, overlay, topOf } from '../git/index.ts';
import { toPosix, refOf, type Scenario } from '../scenarios/index.ts';
import { RehearseError, errorText } from '../errors.ts';
import { broken, runnerOf, type Ran, type StandinUse } from '../kinds/index.ts';
import { fill, type Kind, type Manifest } from '../manifest/index.ts';
import { signIn } from '../people/index.ts';
import {
  stateDir,
  bringDown,
  bringUp,
  liveServices,
  makeRoom,
  release,
  standinsFor,
  type Running,
} from '../services/index.ts';
import { VERSION } from '../version.ts';
import { applyWorld, chainOf } from '../worlds/index.ts';

export { applyWorld };
import { cacheKeyOf, groupsOf } from './cache.ts';
import type { CheckoutInfo, Observation } from './observation.ts';
import { baseVars } from './vars.ts';

export interface SessionOptions {
  world: string | null;
  as: string | null;
  real: ReadonlySet<string>;
  keepUp: boolean;
  progress: (line: string) => void;
  ref: string | null;
  groups?: ReadonlyMap<string, string>;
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

export async function runSide(
  m: Manifest,
  checkout: string,
  scenarios: readonly Scenario[],
  o: SessionOptions,
): Promise<SideRun> {
  const side: SideRun = {
    checkout: infoOf(m, checkout, o.ref),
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
  side.checkout = infoOf(m, checkout, o.ref);
  const groups = o.groups ?? (await groupsOf(m, scenarios, o.world));
  const manifestAs = manifestFolderAsOnBothSides(m);
  const placed = <T>(v: T): T =>
    placedIn(v, [
      [path.resolve(checkout), '{{checkout}}'],
      [path.resolve(m.dir), manifestAs],
    ]);
  const keepDir = path.join(stateDir(m.dir), 'runs', `${Date.now().toString(36)}-${path.basename(checkout)}`);
  mkdirSync(keepDir, { recursive: true });
  const worlds = new Map<string | null, Scenario[]>();
  for (const s of scenarios) worlds.set(worldOf(s, o), [...(worlds.get(worldOf(s, o)) ?? []), s]);
  for (const [world, group] of worlds) {
    const runners = new Map<Kind, Awaited<ReturnType<typeof runnerOf>>>();
    for (const s of group) if (!runners.has(s.kind)) runners.set(s.kind, await runnerOf(s.kind));
    const needed = new Set<string>([
      ...group.flatMap((s) => runners.get(s.kind)!.services(s, m)),
      ...everyServiceWhenTheWorldAdds(m, world),
    ]);
    if (m.signIn?.service) needed.add(m.signIn.service);
    const undeclared = [...needed].filter((name) => !m.services[name]);
    if (undeclared.length) {
      for (const s of group)
        side.notRun.push({
          scenario: s,
          step: 'up',
          says: `It needs the service ${undeclared.join(', ')}, which the manifest doesn't declare.`,
        });
      continue;
    }
    const started: Running[] = [];
    let running: Running[] = await liveServices(m, checkout);
    const vars = () => baseVars(m, checkout, running);
    const leftUp = running.filter((r) => needed.has(r.name));
    const rehearseCanVouchForTheirState = leftUp.length === 0;
    const leftUpInAnotherWorld = leftUp.find((r) => (r.world ?? null) !== world);
    if (leftUpInAnotherWorld) {
      for (const s of group)
        side.notRun.push({
          scenario: s,
          step: 'world',
          says: `${leftUpInAnotherWorld.name} is already up in ${checkout} with ${leftUpInAnotherWorld.world ? `the world ${leftUpInAnotherWorld.world}` : 'no world Rehearse built'}, not ${world ?? 'no world'}: run with --world ${leftUpInAnotherWorld.world ?? '…'}, or stop it with \`rehearse down\`.`,
        });
      continue;
    }
    try {
      const fresh = [...needed].filter((name) => !running.some((r) => r.name === name));
      if (fresh.length) await makeRoom(m, checkout, o.progress);
      if (world && fresh.length) await applyWorld(m, world, 'before', checkout, vars());
      for (const name of Object.keys(m.services).filter((n) => fresh.includes(n))) {
        const r = await bringUp(m, m.services[name]!, checkout, {
          world,
          real: o.real,
          vars: vars(),
          progress: o.progress,
        });
        started.push(r);
        running = [...running, r];
      }
    } catch (error) {
      for (const r of started) await bringDown(m, r, o.progress);
      side.broke = {
        step: error instanceof RehearseError && error.code === 'world' ? 'world' : 'up',
        says: errorText(error),
      };
      return side;
    }
    const notRun = (step: string, says: string) =>
      group.forEach((s) => side.notRun.push({ scenario: s, step, says }));
    try {
      if (world && started.length) await applyWorld(m, world, 'add', checkout, vars());
      let tokens: Record<string, string> = {};
      let signedVars: Record<string, string> = {};
      if (m.signIn || Object.values(m.people).some((p) => p.token)) {
        const v = vars();
        const signed = await signIn(m, {
          cwd: checkout,
          env: {},
          fill: (t) => fill(t, { ...v, ...(world && { world }) }),
        });
        tokens = signed.tokens;
        signedVars = signed.variables;
      }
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
            tokens,
            variables: { ...vars(), ...signedVars, ...(world && { world }) },
            running,
            keep: keepDir,
            progress: o.progress,
          });
        } catch (error) {
          ran = new Map(these.map((s) => [s.id, broken('runner', errorText(error))]));
        }
        const ms = Math.round((Date.now() - begun) / Math.max(1, these.length));
        for (const s of these) {
          const r = ran.get(s.id);
          if (!r) continue;
          if (
            r.broke &&
            ['world', 'signIn', 'runner', 'driver', 'up'].includes(r.broke.step) &&
            r.observed === null
          ) {
            side.notRun.push({ scenario: s, step: r.broke.step, says: r.broke.says });
            continue;
          }
          const services = runner.services(s, m);
          const person = personOf(s, o);
          side.observations.set(s.id, {
            v: 1,
            ok: r.ok,
            scenario: refOf(s),
            checkout: side.checkout,
            world,
            person,
            standins: standinUses(m, services, o.real),
            failures: placed(r.failures),
            broke: placed(r.broke),
            observed: placed(r.observed),
            artifacts: r.artifacts,
            ms,
            at: new Date().toISOString(),
            rehearse: VERSION,
            runner: runner.version,
            cacheKey:
              side.checkout.commit && !side.checkout.dirty && rehearseCanVouchForTheirState
                ? cacheKeyOf({
                    group: groups.get(s.id) ?? null,
                    commit: side.checkout.commit,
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
      notRun(
        error instanceof RehearseError && error.code === 'sign_in'
          ? 'signIn'
          : error instanceof RehearseError && error.code === 'world'
            ? 'world'
            : 'runner',
        errorText(error),
      );
    } finally {
      if (o.keepUp) for (const r of started) release(r);
      else for (const r of started.toReversed()) await bringDown(m, r, o.progress);
    }
  }
  return side;
}
