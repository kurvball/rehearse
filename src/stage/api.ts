import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { compare, lineOf, type Counts } from '../compare/index.ts';
import { RehearseError } from '../errors.ts';
import { gitOr, infoOf } from '../git/index.ts';
import type { CallSpec } from '../kinds/index.ts';
import type { Manifest } from '../manifest/index.ts';
import { scrub } from '../people/index.ts';
import { pinnedOf, type Copies } from '../repositories/index.ts';
import { runSide, type Observation } from '../run/index.ts';
import { readScenarios, refOf, type Scenario } from '../scenarios/index.ts';
import { validate } from '../schema.ts';
import type { LastCompared } from './compared.ts';
import {
  bodyOf,
  personIn,
  nameIn,
  sideOf,
  speakerIn,
  str,
  worldIn,
  type Handler,
  type Side,
  type Speaker,
} from './http.ts';
import type { ServicesForSending } from './sending.ts';

export interface StageScope {
  m: Manifest;
  asked: {
    repo: string;
    cwd: string;
    head: string | null;
    base: string | null;
    announce: string | null;
    announceFrom: 'changesets' | null;
    said: readonly string[];
    progress: (line: string) => void;
  };
  head: { path: string; ref: string | null };
  baseRef: string;
  checkoutOf(side: Side): Promise<string>;
  copiesOn(side: Side): Promise<Copies>;
  scenarioOn(side: Side, id: string): Promise<Scenario | null>;
  runs: Map<string, Observation>;
  compared: LastCompared;
  sending: ServicesForSending;
  triesFile: string;
}

const readObservation = (file: string | null): Observation | null => {
  if (!file) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Observation;
  } catch {
    return null;
  }
};

const triesIn = (triesFile: string, id: string): unknown[] => {
  if (!existsSync(triesFile)) return [];
  return readFileSync(triesFile, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { scenario: string })
    .filter((t) => t.scenario === id)
    .toReversed();
};

export function apiOf(s: StageScope): Record<string, Handler> {
  const { m, head, baseRef, runs, compared } = s;
  const worldOf = (v: unknown) => worldIn(m, v);
  const personOf = (v: unknown) => personIn(m, v);
  const you = (): Speaker | null => {
    const name = nameIn(gitOr(head.path, ['config', 'user.name']));
    return name ? { kind: 'person', name } : null;
  };
  const scrubbed = (who: Speaker | undefined): Speaker | undefined =>
    who && {
      ...who,
      name: scrub(who.name, s.sending.tokens()),
      ...(who.onBehalfOf !== undefined && { onBehalfOf: scrub(who.onBehalfOf, s.sending.tokens()) }),
    };
  return {
    'GET /api/index': async () => {
      const read = await readScenarios(m, head.path);
      const { whole: w, partial: p } = compared.reread();
      const c = w.comparison ?? p.comparison;
      const scenarios = read.scenarios.map((sc) => ({
        ...refOf(sc),
        world: sc.world,
        person: sc.person,
        service: sc.service,
        verdict: compared.newerEntryOf(sc.id)?.verdict ?? null,
      }));
      const entries = read.scenarios.flatMap((sc) => compared.newerEntryOf(sc.id) ?? []);
      const since = compared.someComparedOnItsOwnSince(w.at);
      const tally = () => {
        const n: Counts = {
          same: 0,
          said: 0,
          announced: 0,
          edited: 0,
          unsaid: 0,
          new: 0,
          fails: 0,
          failsOnBoth: 0,
          gone: w.comparison?.counts.gone ?? 0,
          notRun: w.comparison?.counts.notRun ?? 0,
        };
        for (const e of entries) {
          n[e.verdict] += 1;
          if (e.verdict === 'said' && e.said) n[e.said] += 1;
          if (e.verdict === 'fails' && e.failsOnBase) n.failsOnBoth += 1;
        }
        return lineOf(n);
      };
      return {
        v: 1,
        manifest: m.file,
        head: infoOf(m, head.path, head.ref),
        base: { ref: baseRef, commit: c?.base.checkout.commit ?? null },
        line:
          w.comparison && !since
            ? w.comparison.line
            : entries.length === 0
              ? null
              : w.comparison
                ? tally()
                : `${entries.length} of ${scenarios.length} compared · ${tally()}`,
        comparedAt: c ? new Date(w.comparison ? w.at : p.at).toISOString() : null,
        scenarios,
        gone: c?.gone ?? [],
        refused: read.refused,
        people: Object.keys(m.people),
        person: m.defaults.person,
        worlds: Object.keys(m.worlds),
        world: m.defaults.world,
        you: you(),
      };
    },
    'GET /api/scenario': async (_req, url) => {
      const id = url.searchParams.get('id') ?? '';
      const sc = await s.scenarioOn('head', id);
      const entry = compared.newerEntryOf(id);
      if (!sc && !entry) throw new RehearseError('no_scenario', `There is no scenario “${id}”.`);
      const spec =
        sc?.kind === 'call'
          ? {
              text: (sc.spec as CallSpec).call.lines.join('\n'),
              request: `${(sc.spec as CallSpec).call.method} ${(sc.spec as CallSpec).call.url}`,
            }
          : (sc?.spec ?? null);
      return {
        v: 1,
        scenario: sc
          ? { ...refOf(sc), world: sc.world, person: sc.person, service: sc.service }
          : entry!.scenario,
        spec,
        comparison: entry,
        base: runs.get(`base|${id}`) ?? readObservation(entry?.observations.base ?? null),
        head: runs.get(`head|${id}`) ?? readObservation(entry?.observations.head ?? null),
        tries: triesIn(s.triesFile, id),
      };
    },
    'POST /api/run': async (req) => {
      const b = await bodyOf(req);
      const id = str(b.id) ?? '';
      const side = sideOf(b.side);
      const world = worldOf(b.world);
      const as = personOf(b.person);
      const checkout = await s.checkoutOf(side);
      const sc = await s.scenarioOn(side, id);
      if (!sc) throw new RehearseError('no_scenario', `The ${side} has no scenario “${id}”.`);
      await s.sending.takeDown();
      const run = await runSide(m, checkout, [sc], {
        world,
        as,
        real: new Set(),
        keepUp: false,
        progress: s.asked.progress,
        ref: side === 'base' ? baseRef : head.ref,
        copies: await s.copiesOn(side),
      });
      const ob = run.observations.get(id);
      if (!ob) {
        const why = run.broke ?? run.notRun[0];
        throw new RehearseError(
          'not_run',
          `It didn't run on the ${side}${why ? ` (${why.step}): ${why.says}` : '.'}`,
        );
      }
      runs.set(`${side}|${id}`, ob);
      return ob;
    },
    'POST /api/compare': async (req) => {
      const b = await bodyOf(req);
      const id = str(b.id) ?? '';
      const world = worldOf(b.world);
      const as = personOf(b.person);
      if (!(await s.scenarioOn('head', id)) && !compared.newerEntryOf(id))
        throw new RehearseError('no_scenario', `There is no scenario “${id}”.`);
      await s.sending.takeDown();
      const c = await compare(m, {
        repo: s.asked.repo,
        cwd: s.asked.cwd,
        head: s.asked.head,
        base: s.asked.base,
        headRepositories: pinnedOf(await s.copiesOn('head')),
        baseRepositories: pinnedOf(await s.copiesOn('base')),
        ids: [id],
        affected: false,
        announce: s.asked.announce,
        announceFrom: s.asked.announceFrom,
        said: [...s.asked.said],
        fresh: false,
        world,
        as,
        real: new Set(),
        progress: s.asked.progress,
      });
      const entry = c.scenarios.find((e) => e.scenario.id === id) ?? null;
      if (entry) {
        runs.delete(`base|${id}`);
        runs.delete(`head|${id}`);
      }
      return { v: 1, line: c.line, base: c.base, head: c.head, entry, notRun: c.notRun };
    },
    'POST /api/try': async (req) => {
      const b = await bodyOf(req);
      const id = str(b.id) ?? '';
      if (typeof b.works !== 'boolean')
        throw new RehearseError('usage', 'Say whether it works: works is true or false.');
      const entry = compared.newerEntryOf(id);
      if (!entry && !(await s.scenarioOn('head', id)))
        throw new RehearseError('no_scenario', `There is no scenario “${id}”.`);
      const speaker = scrubbed(speakerIn(b.speaker));
      const c = compared.latest();
      const line = {
        v: 1,
        scenario: id,
        works: b.works,
        note: typeof b.note === 'string' ? scrub(b.note.slice(0, 4000), s.sending.tokens()) : '',
        ...(speaker && { speaker }),
        world: worldOf(b.world),
        person: personOf(b.person),
        mode: str(b.mode) ?? 'head',
        verdict: entry?.verdict ?? null,
        base: c?.base.checkout.commit ?? null,
        head: infoOf(m, head.path, head.ref).commit,
        at: new Date().toISOString(),
      };
      const invalid = validate('try', line);
      if (invalid.length) throw new RehearseError('usage', invalid[0]!.says);
      appendFileSync(s.triesFile, `${JSON.stringify(line)}\n`);
      return line;
    },
    'GET /api/tries': async (_req, url) => ({
      v: 1,
      tries: triesIn(s.triesFile, url.searchParams.get('id') ?? ''),
    }),
  };
}
