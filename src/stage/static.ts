import { createHash } from 'node:crypto';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import type { Compared, Comparison } from '../compare/index.ts';
import { RehearseError } from '../errors.ts';
import type { Artifact } from '../kinds/index.ts';
import type { Manifest } from '../manifest/index.ts';
import type { CheckoutInfo, Observation } from '../run/index.ts';
import type { ScenarioRef } from '../scenarios/index.ts';
import { stateDir } from '../services/index.ts';
import { BUILT_PAGE, fileThePageMayShow } from './files.ts';

export interface StaticCopy {
  v: 1;
  dir: string;
  comparison: 'whole' | 'partial';
  comparedAt: string;
  base: CheckoutInfo;
  head: CheckoutInfo;
  line: string;
  scenarios: number;
  artifacts: number;
}

interface NotRun {
  side: 'base' | 'head';
  step: string;
  says: string;
}

const MARKED_AS_A_STATIC_COPY = 'data-stage="static"';
const WRITTEN_BY_AN_EARLIER_COPY = ['index.html', 'page', 'data'];
const ARTIFACTS_THE_PAGE_SHOWS = new Set(['screenshot', 'input']);

const shortHash = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 16);

export const headWords = (head: CheckoutInfo): string =>
  `${head.commit ? head.commit.slice(0, 8) : (head.ref ?? path.basename(head.path))}${head.dirty ? ' + changes' : ''}`;

export const baseWords = (base: CheckoutInfo): string =>
  `${base.ref ?? 'the base'}${base.commit ? `@${base.commit.slice(0, 8)}` : ''}`;

function latestComparison(m: Manifest): { kind: StaticCopy['comparison']; at: Date; comparison: Comparison } {
  const dir = path.join(stateDir(m.dir), 'compare');
  for (const [kind, name] of [
    ['whole', 'latest.json'],
    ['partial', 'latest-partial.json'],
  ] as const) {
    const file = path.join(dir, name);
    if (!existsSync(file)) continue;
    try {
      return {
        kind,
        at: statSync(file).mtime,
        comparison: JSON.parse(readFileSync(file, 'utf8')) as Comparison,
      };
    } catch {
      throw new RehearseError('no_comparison', `${file} can't be read: run rehearse compare again.`);
    }
  }
  throw new RehearseError(
    'no_comparison',
    'There is no comparison to copy yet: run rehearse compare first, then rehearse stage --static again.',
  );
}

const anEarlierCopy = (dir: string): boolean => {
  try {
    return readFileSync(path.join(dir, 'index.html'), 'utf8').includes(MARKED_AS_A_STATIC_COPY);
  } catch {
    return false;
  }
};

function readiedFolder(dir: string): void {
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
    return;
  }
  if (!statSync(dir).isDirectory())
    throw new RehearseError('exists', `${dir} is a file: give a folder for the static copy.`);
  if (readdirSync(dir).length === 0) return;
  if (!anEarlierCopy(dir))
    throw new RehearseError(
      'exists',
      `${dir} holds other files: give an empty folder, or one an earlier rehearse stage --static wrote.`,
    );
  for (const own of WRITTEN_BY_AN_EARLIER_COPY) rmSync(path.join(dir, own), { recursive: true, force: true });
}

function writePage(dir: string): void {
  if (!existsSync(path.join(BUILT_PAGE, 'main.js')))
    throw new RehearseError('stage', "The stage's page isn't built: run pnpm build in Rehearse.");
  const own = path.join(BUILT_PAGE, 'index.html');
  cpSync(BUILT_PAGE, path.join(dir, 'page'), { recursive: true, filter: (from) => from !== own });
  const html = readFileSync(own, 'utf8')
    .replace('<html ', `<html ${MARKED_AS_A_STATIC_COPY} `)
    .replace(/\b(href|src)="(?![a-z]+:)/g, '$1="page/');
  writeFileSync(path.join(dir, 'index.html'), html);
}

function artifactCopier(dir: string, roots: readonly string[]) {
  const copied = new Map<string, string>();
  const copy = (a: Artifact): Artifact[] => {
    if (!ARTIFACTS_THE_PAGE_SHOWS.has(a.kind)) return [];
    const real = fileThePageMayShow(a.path, roots);
    if (!real) return [];
    let at = copied.get(real);
    if (!at) {
      at = `data/files/${shortHash(real)}/${path.basename(a.path)}`;
      mkdirSync(path.dirname(path.join(dir, at)), { recursive: true });
      copyFileSync(real, path.join(dir, at));
      copied.set(real, at);
    }
    return [{ ...a, path: at }];
  };
  return { copy, count: () => copied.size };
}

const readObservation = (file: string | null): Observation | null => {
  if (!file) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Observation;
  } catch {
    return null;
  }
};

const shownRef = (s: ScenarioRef) => ({
  id: s.id,
  kind: s.kind,
  name: s.name,
  file: s.file,
  ...(s.line !== undefined && { line: s.line }),
  area: s.area,
});

const shownComparison = (e: Compared) => ({
  verdict: e.verdict,
  changed: e.changed,
  said: e.said,
  why: e.why,
  failsOnBase: e.failsOnBase,
  failsOnHead: e.failsOnHead,
  differences: e.differences,
  setAside: e.setAside,
});

export function writeStaticCopy(m: Manifest, dir: string): StaticCopy {
  const { kind, at, comparison: c } = latestComparison(m);
  readiedFolder(dir);
  writePage(dir);
  const artifacts = artifactCopier(dir, [stateDir(m.dir), c.head.checkout.path, c.base.checkout.path]);
  const shown = (o: Observation | null) =>
    o && {
      ok: o.ok,
      failures: o.failures,
      broke: o.broke,
      observed: o.observed,
      artifacts: o.artifacts.flatMap(artifacts.copy),
    };
  const notRun = new Map<string, { scenario: ScenarioRef; sides: NotRun[] }>();
  for (const n of c.notRun) {
    const seen = notRun.get(n.scenario.id) ?? { scenario: n.scenario, sides: [] };
    seen.sides.push({ side: n.side, step: n.step, says: n.says });
    notRun.set(n.scenario.id, seen);
  }
  const each = [
    ...c.scenarios.map((e) => ({ scenario: e.scenario, entry: e as Compared | null, sides: [] as NotRun[] })),
    ...[...notRun.values()].map((n) => ({ scenario: n.scenario, entry: null, sides: n.sides })),
  ];
  mkdirSync(path.join(dir, 'data', 'scenarios'), { recursive: true });
  const rows = each.map(({ scenario, entry, sides }) => {
    const data = `data/scenarios/${shortHash(scenario.id)}.json`;
    const base = readObservation(entry?.observations.base ?? null);
    const head = readObservation(entry?.observations.head ?? null);
    const detail = {
      v: 1,
      scenario: { ...shownRef(scenario), world: head?.world ?? null, person: head?.person ?? null },
      spec: null,
      comparison: entry && shownComparison(entry),
      base: shown(base),
      head: shown(head),
      notRun: sides,
      tries: [],
    };
    writeFileSync(path.join(dir, data), `${JSON.stringify(detail)}\n`);
    return { ...shownRef(scenario), verdict: entry?.verdict ?? null, data };
  });
  const index = {
    v: 1,
    head: {
      path: path.basename(c.head.checkout.path),
      ref: c.head.checkout.ref,
      commit: c.head.checkout.commit,
      dirty: c.head.checkout.dirty,
    },
    base: { ref: c.base.checkout.ref ?? m.base, commit: c.base.checkout.commit },
    line: c.line,
    comparedAt: at.toISOString(),
    comparison: kind,
    scenarios: rows,
    people: [],
    person: null,
    worlds: [],
    world: null,
  };
  writeFileSync(path.join(dir, 'data', 'index.json'), `${JSON.stringify(index)}\n`);
  return {
    v: 1,
    dir,
    comparison: kind,
    comparedAt: at.toISOString(),
    base: { ...c.base.checkout, ref: c.base.checkout.ref ?? m.base },
    head: c.head.checkout,
    line: c.line,
    scenarios: rows.length,
    artifacts: artifacts.count(),
  };
}
