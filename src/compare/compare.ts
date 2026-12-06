import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { affected } from '../affected/index.ts';
import { RehearseError, errorText } from '../errors.ts';
import { checkoutFor, infoOf, commitOf, gitOr, topOf } from '../git/index.ts';
import { runnerOf, type Failure } from '../kinds/index.ts';
import { loadManifest, type Manifest } from '../manifest/index.ts';
import {
  cached,
  cacheKeyOf,
  commitsOf,
  dirtyAnywhere,
  groupsOf,
  keep,
  runSideSharing,
  slotsFor,
  type CheckoutInfo,
  type Observation,
  type NotRun,
  type SessionOptions,
  type SideRun,
  withCopies,
} from '../run/index.ts';
import {
  readScenarios,
  refOf,
  globToRegExp,
  type Refused,
  type Scenario,
  type ScenarioRef,
} from '../scenarios/index.ts';
import { copiesFor, refuseUnknownRepositories, type Copies } from '../repositories/index.ts';
import { runningServices, stateDir } from '../services/index.ts';
import { announcedBy, announcementFor } from './announce.ts';
import type { Difference } from './diff.ts';
import { nonZeroCounts, noCounts, rulesOf, type Counts as AsideCounts } from './setaside.ts';
import { lineOf, verdictOf, type Counts, type Verdict } from './verdict.ts';

export interface CompareOptions {
  repo: string;
  cwd: string;
  head: string | null;
  base: string | null;
  ids: string[];
  affected: boolean;
  announce: string | null;
  announceFrom?: 'changesets' | null;
  said: string[];
  fresh: boolean;
  world: string | null;
  as: string | null;
  real: ReadonlySet<string>;
  progress: (line: string) => void;
  parallel?: number;
  baseRepositories?: Readonly<Record<string, string>>;
  headRepositories?: Readonly<Record<string, string>>;
}

export interface Side {
  checkout: CheckoutInfo;
  ok: boolean;
  step: string | null;
  says: string | null;
  cached: number;
}

export interface Compared {
  scenario: ScenarioRef;
  verdict: Verdict;
  changed: boolean;
  said: 'announced' | 'edited' | null;
  edited: boolean;
  why: string | null;
  failsOnBase: boolean;
  failsOnHead: boolean;
  differences: Difference[];
  setAside: Partial<AsideCounts>;
  failures: Failure[];
  baseFailures: Failure[];
  cached: boolean;
  observations: { base: string | null; head: string | null };
}

export interface Comparison {
  v: 1;
  ok: boolean;
  base: Side;
  head: Side;
  line: string;
  counts: Counts;
  scenarios: Compared[];
  notRun: { scenario: ScenarioRef; side: 'base' | 'head'; step: string; says: string }[];
  gone: ScenarioRef[];
  announcedUnchanged: { scenario: string; why: string }[];
  byChange: { path: string; scenarios: string[] }[];
  standins: Observation['standins'];
  refused: { side: 'base' | 'head'; file: string; line?: number; says: string }[];
  ms: number;
}

const emptyCounts = (): Counts => ({
  same: 0,
  said: 0,
  announced: 0,
  edited: 0,
  unsaid: 0,
  new: 0,
  fails: 0,
  failsOnBoth: 0,
  gone: 0,
  notRun: 0,
});

const hashId = (id: string) => createHash('sha256').update(id).digest('hex').slice(0, 16);

function sideOf(info: CheckoutInfo, broke: { step: string; says: string } | null, cachedCount = 0): Side {
  return {
    checkout: info,
    ok: broke === null,
    step: broke?.step ?? null,
    says: broke?.says ?? null,
    cached: cachedCount,
  };
}

export function changedFiles(head: string, baseCommit: string): string[] {
  const diff = gitOr(head, ['diff', '--name-only', baseCommit]) ?? '';
  const untracked = gitOr(head, ['ls-files', '--others', '--exclude-standard']) ?? '';
  return [...new Set([...diff.split('\n'), ...untracked.split('\n')].filter(Boolean))].sort();
}

function select(all: readonly Scenario[], ids: readonly string[]): Scenario[] {
  if (ids.length === 0) return [...all];
  return all.filter((s) =>
    ids.some((id) => id === s.id || (/[*?{[]/.test(id) && globToRegExp(id).test(s.id))),
  );
}

function cachedWholeGroupsOnly(
  found: Map<string, Observation>,
  scenarios: readonly Scenario[],
  groups: ReadonlyMap<string, string>,
): Map<string, Observation> {
  const missesAMember = (group: string) =>
    scenarios.some((x) => groups.get(x.id) === group && !found.has(x.id));
  for (const s of scenarios) {
    const group = groups.get(s.id);
    if (group && missesAMember(group))
      for (const x of scenarios) if (groups.get(x.id) === group) found.delete(x.id);
  }
  return found;
}

async function fromCache(
  m: Manifest,
  info: CheckoutInfo,
  scenarios: readonly Scenario[],
  o: CompareOptions,
  groups: ReadonlyMap<string, string>,
): Promise<Map<string, Observation>> {
  const found = new Map<string, Observation>();
  if (o.fresh || !info.commit || dirtyAnywhere(info)) return found;
  for (const s of scenarios) {
    const runner = await runnerOf(s.kind);
    const key = cacheKeyOf({
      group: groups.get(s.id) ?? null,
      commit: info.commit,
      copies: commitsOf(info),
      scenario: s,
      world: o.world ?? s.world,
      person: o.as ?? s.person,
      real: [...o.real],
      runner,
      manifest: m,
    });
    const hit = cached(m, info.commit, key);
    if (hit) found.set(s.id, hit);
  }
  return cachedWholeGroupsOnly(found, scenarios, groups);
}

interface HeadSide {
  info: CheckoutInfo;
  hits: Map<string, Observation>;
  run: SideRun;
}

function bothSidesMayRunAtOnce(m: Manifest, base: CheckoutInfo, head: CheckoutInfo): boolean {
  const onlyTheseTwo = new Set([path.resolve(base.path), path.resolve(head.path)]);
  const headCouldReadWhatTheBaseKeeps =
    !dirtyAnywhere(head) &&
    head.commit === base.commit &&
    JSON.stringify(commitsOf(head)) === JSON.stringify(commitsOf(base));
  return (
    m.budget.services >= 2 &&
    !headCouldReadWhatTheBaseKeeps &&
    runningServices(m.dir).every((r) => onlyTheseTwo.has(path.resolve(r.checkout)))
  );
}

const latestComparisonFile = (m: Manifest, everyScenario: boolean) =>
  path.join(stateDir(m.dir), 'compare', everyScenario ? 'latest.json' : 'latest-partial.json');

function setAsideChangedOnTheBase(m: Manifest, base: string): boolean {
  const inTheRepository = path.relative(topOf(m.dir) ?? m.dir, m.file);
  if (inTheRepository.startsWith('..') || path.isAbsolute(inTheRepository)) return false;
  try {
    return (
      JSON.stringify(loadManifest(path.join(base, inTheRepository)).setAside) !== JSON.stringify(m.setAside)
    );
  } catch {
    return false;
  }
}

export async function compare(m: Manifest, o: CompareOptions): Promise<Comparison> {
  const begun = Date.now();
  const parallel = o.parallel ?? 1;
  const slots = slotsFor(parallel);
  const session = (ref: string | null): SessionOptions => ({
    world: o.world,
    as: o.as,
    real: o.real,
    keepUp: false,
    progress: o.progress,
    ref,
    parallel,
  });
  const head = o.head
    ? await checkoutFor(m, o.repo, o.head, o.progress, [], o.cwd)
    : { path: o.repo, ref: null };
  refuseUnknownRepositories(m, o.baseRepositories ?? {});
  const headCopies = await copiesFor(m, o.headRepositories ?? {}, head.path, o.progress, o.cwd);
  const headInfoOf = () => withCopies(infoOf(m, head.path, head.ref), headCopies);
  const baseRef = o.base ?? m.base;
  const everyScenario = o.ids.length === 0 && !o.affected;
  let base: { path: string; ref: string | null };
  let baseCopies: Copies = {};
  try {
    base = await checkoutFor(m, head.path, baseRef, o.progress, [head.path], o.cwd);
    baseCopies = await copiesFor(m, o.baseRepositories ?? {}, base.path, o.progress, o.cwd);
  } catch (error) {
    const info: CheckoutInfo = { path: '', ref: baseRef, commit: commitOf(head.path, baseRef), dirty: false };
    return failedBase(
      m,
      info,
      headInfoOf(),
      error instanceof RehearseError && ['git', 'no_checkout'].includes(error.code) ? 'checkout' : 'prepare',
      errorText(error),
      begun,
      everyScenario,
    );
  }
  if (path.resolve(base.path) === path.resolve(head.path))
    throw new RehearseError(
      'usage',
      `The base and the head are the same checkout (${head.path}): name a base ref, or another folder.`,
      { exit: 2 },
    );
  const announced = announcedBy(m, o, () => ({
    base: { folder: topOf(base.path) ?? base.path },
    head: { folder: topOf(head.path) ?? head.path },
  }));

  const headRead = await readScenarios(m, head.path);
  const baseRead = await readScenarios(m, base.path);
  let headScenarios = select(headRead.scenarios, o.ids);
  const headIds = new Set(headRead.scenarios.map((s) => s.id));
  let baseScenarios = select(baseRead.scenarios, o.ids);
  if (o.affected) {
    const baseCommit = commitOf(base.path);
    const files = baseCommit ? changedFiles(head.path, baseCommit) : [];
    const reach = await affected(m, head.path, files, headScenarios);
    if (reach.inert.length && reach.said) o.progress(reach.said);
    const ids = new Set(reach.reached.map((r) => r.scenario.id));
    headScenarios = headScenarios.filter((s) => ids.has(s.id));
    const baseReach = await affected(m, base.path, files, baseScenarios);
    const baseIds = new Set([...ids, ...baseReach.reached.map((r) => r.scenario.id)]);
    baseScenarios = baseScenarios.filter((s) => baseIds.has(s.id));
  }

  const baseInfo = withCopies(infoOf(m, base.path, base.ref), baseCopies);
  const baseRunsOnlyWhatTheHeadStillHas = baseScenarios.filter(
    (s) => headIds.has(s.id) && headScenarios.some((h) => h.id === s.id),
  );
  const baseGroups = await groupsOf(m, baseRunsOnlyWhatTheHeadStillHas, o.world);
  const hits = await fromCache(m, baseInfo, baseRunsOnlyWhatTheHeadStillHas, o, baseGroups);
  if (hits.size)
    o.progress(
      `${hits.size} base observation${hits.size === 1 ? '' : 's'} read from the cache (${baseInfo.commit?.slice(0, 12)}).`,
    );
  const runHead = async (info: CheckoutInfo): Promise<HeadSide> => {
    const groups = await groupsOf(m, headScenarios, o.world);
    const headHits = await fromCache(m, info, headScenarios, o, groups);
    const run = await runSideSharing(
      m,
      head.path,
      headScenarios.filter((s) => !headHits.has(s.id)),
      { ...session(head.ref), groups, copies: headCopies },
      slots,
    );
    return { info, hits: headHits, run };
  };
  let headAlongside: Promise<HeadSide> | null = null;
  if (parallel >= 2) {
    const headAsItIs = headInfoOf();
    if (bothSidesMayRunAtOnce(m, baseInfo, headAsItIs)) headAlongside = runHead(headAsItIs);
  }
  const headDone = headAlongside?.then(
    () => undefined,
    () => undefined,
  );
  const baseRun = await runSideSharing(
    m,
    base.path,
    baseRunsOnlyWhatTheHeadStillHas.filter((s) => !hits.has(s.id)),
    { ...session(base.ref), groups: baseGroups, copies: baseCopies },
    slots,
  ).catch(async (error: unknown) => {
    await headDone;
    throw error;
  });
  if (baseRun.broke) {
    await headDone;
    return failedBase(
      m,
      baseRun.checkout,
      headInfoOf(),
      baseRun.broke.step,
      baseRun.broke.says,
      begun,
      everyScenario,
      [
        ...baseRead.refused.map((r: Refused) => ({ side: 'base' as const, ...r })),
        ...headRead.refused.map((r: Refused) => ({ side: 'head' as const, ...r })),
      ],
    );
  }
  const baseObs = new Map([...hits, ...baseRun.observations]);
  for (const ob of baseRun.observations.values()) keep(m, ob);

  const { info: headInfo, hits: headHits, run: headRun } = await (headAlongside ?? runHead(headInfoOf()));
  const headObs = new Map([...headHits, ...headRun.observations]);
  for (const ob of headRun.observations.values()) keep(m, ob);

  const out: Comparison = {
    v: 1,
    ok: false,
    base: sideOf(baseRun.checkout.commit ? baseRun.checkout : baseInfo, null, hits.size),
    head: sideOf(headRun.checkout.commit ? headRun.checkout : headInfo, headRun.broke, headHits.size),
    line: '',
    counts: emptyCounts(),
    scenarios: [],
    notRun: [],
    gone: [],
    announcedUnchanged: [],
    byChange: [],
    standins: [],
    refused: [
      ...baseRead.refused.map((r: Refused) => ({ side: 'base' as const, ...r })),
      ...headRead.refused.map((r: Refused) => ({ side: 'head' as const, ...r })),
    ],
    ms: 0,
  };
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = path.join(stateDir(m.dir), 'compare', stamp);
  const store = (side: 'base' | 'head', ob: Observation): string => {
    const file = path.join(dir, side, `${hashId(ob.scenario.id)}.json`);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(ob)}\n`);
    return file;
  };
  const notRunOf = (side: 'base' | 'head', list: NotRun[]) =>
    list.forEach((n) => out.notRun.push({ scenario: refOf(n.scenario), side, step: n.step, says: n.says }));
  if (headRun.broke) {
    out.counts.notRun = headScenarios.length;
    for (const s of headScenarios)
      out.notRun.push({
        scenario: refOf(s),
        side: 'head',
        step: headRun.broke.step,
        says: headRun.broke.says,
      });
  }
  notRunOf('base', baseRun.notRun);
  notRunOf('head', headRun.notRun);
  const notRunIds = new Set(out.notRun.map((n) => n.scenario.id));
  const rulesChanged = setAsideChangedOnTheBase(m, base.path);
  const baseById = new Map(baseScenarios.map((s) => [s.id, s]));
  const allBase = new Map(baseRead.scenarios.map((s) => [s.id, s]));
  const standins = new Map<string, Observation['standins'][number]>();
  for (const s of headRun.broke ? [] : headScenarios) {
    if (notRunIds.has(s.id)) continue;
    const h = headObs.get(s.id);
    if (!h) continue;
    for (const x of h.standins) standins.set(x.name, x);
    const b = baseObs.get(s.id);
    const onBase = s.from === 'manifest' || allBase.has(s.id);
    const runner = await runnerOf(s.kind);
    const aside = noCounts();
    let differences: Difference[] = [];
    if (b && b.observed && h.observed)
      differences = runner.compare(
        b.observed,
        h.observed,
        rulesOf(m.setAside, runner.unordered?.(s, m) ?? false),
        aside,
        s,
        m,
      );
    else if (b && (b.observed === null) !== (h.observed === null))
      differences = [
        {
          path: 'observed',
          base: b.observed ? 'something' : 'nothing',
          head: h.observed ? 'something' : 'nothing',
          count: 1,
        },
      ];
    const baseScenario = baseById.get(s.id) ?? allBase.get(s.id);
    const aContract = s.contract === true || baseScenario?.contract === true;
    const edited =
      (s.from === 'checkout' && baseScenario !== undefined && baseScenario.definition !== s.definition) ||
      (aContract && rulesChanged);
    const announcement = announcementFor(s.id, announced);
    const said = announcement ? 'announced' : edited && !aContract ? 'edited' : null;
    if (aContract && edited && differences.length === 0)
      differences.push({
        path: rulesChanged ? 'set-aside rules in rehearse.yaml' : 'its definition',
        base: 'as on the base',
        head: 'edited',
        count: 1,
      });
    const changed = differences.length > 0;
    const failsOnHead = !h.ok;
    const failsOnBase = b ? !b.ok : false;
    const verdict = verdictOf({ onBase: onBase && b !== undefined, failsOnHead, changed, said });
    out.scenarios.push({
      scenario: h.scenario,
      verdict,
      changed,
      said,
      edited,
      why: announcement?.why ?? null,
      failsOnBase,
      failsOnHead,
      differences,
      setAside: nonZeroCounts(aside),
      failures: h.failures,
      baseFailures: b?.failures ?? [],
      cached: b?.cached ?? false,
      observations: { base: b ? store('base', b) : null, head: store('head', h) },
    });
    out.counts[verdict] += 1;
    if (verdict === 'said') out.counts[said === 'announced' ? 'announced' : 'edited'] += 1;
    if (verdict === 'fails' && failsOnBase) out.counts.failsOnBoth += 1;
  }
  out.gone = baseScenarios.filter((s) => !headIds.has(s.id)).map(refOf);
  const goneContractsUnsaid = out.gone.filter(
    (g) => g.contract === true && !announcementFor(g.id, announced),
  );
  out.counts.gone = out.gone.length;
  out.counts.notRun = new Set(out.notRun.map((n) => n.scenario.id)).size;
  for (const a of announced) {
    const named = out.scenarios.filter((c) => announcementFor(c.scenario.id, [a]));
    const comparedGoneOrNotRun = [
      ...out.scenarios.map((c) => c.scenario.id),
      ...out.gone.map((g) => g.id),
      ...out.notRun.map((n) => n.scenario.id),
    ];
    const mayBeATypo =
      everyScenario && out.head.ok && !comparedGoneOrNotRun.some((id) => announcementFor(id, [a]));
    if (mayBeATypo)
      out.refused.push({
        side: 'head',
        file: a.from ?? '--said',
        says: `The announcement names ${a.scenario}, which matches no scenario compared.`,
      });
    if (named.length > 0 && named.every((c) => !c.changed))
      out.announcedUnchanged.push({ scenario: a.scenario, why: a.why });
  }
  const byPath = new Map<string, Set<string>>();
  for (const c of out.scenarios.filter((x) => x.verdict === 'unsaid'))
    for (const d of c.differences) byPath.set(d.path, (byPath.get(d.path) ?? new Set()).add(c.scenario.id));
  out.byChange = [...byPath]
    .map(([p, ids]) => ({ path: p, scenarios: [...ids] }))
    .sort((a, b) => b.scenarios.length - a.scenarios.length);
  out.standins = [...standins.values()];
  out.line = lineOf(out.counts);
  out.ok =
    out.base.ok &&
    out.head.ok &&
    out.counts.notRun === 0 &&
    out.counts.fails === 0 &&
    out.counts.unsaid === 0 &&
    goneContractsUnsaid.length === 0;
  out.ms = Date.now() - begun;
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'comparison.json'), `${JSON.stringify(out, null, 2)}\n`);
  writeFileSync(latestComparisonFile(m, everyScenario), `${JSON.stringify(out, null, 2)}\n`);
  return out;
}

function failedBase(
  m: Manifest,
  base: CheckoutInfo,
  head: CheckoutInfo,
  step: string,
  says: string,
  begun: number,
  everyScenario: boolean,
  refused: Comparison['refused'] = [],
): Comparison {
  const out: Comparison = {
    v: 1,
    ok: false,
    base: { checkout: base, ok: false, step, says, cached: 0 },
    head: { checkout: head, ok: true, step: null, says: null, cached: 0 },
    line: `The base didn't come up (${step}): ${says}`,
    counts: emptyCounts(),
    scenarios: [],
    notRun: [],
    gone: [],
    announcedUnchanged: [],
    byChange: [],
    standins: [],
    refused,
    ms: Date.now() - begun,
  };
  mkdirSync(path.join(stateDir(m.dir), 'compare'), { recursive: true });
  writeFileSync(latestComparisonFile(m, everyScenario), `${JSON.stringify(out, null, 2)}\n`);
  return out;
}
