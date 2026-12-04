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
import { validate } from '../schema.ts';
import { stateDir } from '../services/index.ts';
import { baseAsked, ofThisHeadAndBase, type BaseAsked } from './compared.ts';
import { BUILT_PAGE } from './files.ts';
import {
  anImage,
  asPlainText,
  manifestPlaceholder,
  placeholdersFor,
  publishableFrom,
  textScrubbed,
} from './public.ts';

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

export interface StaticOptions {
  head: string;
  base: string;
  cwd: string;
  page?: string;
}

interface Publish {
  to: string;
  bytes: Buffer | null;
}

interface Chosen {
  kind: StaticCopy['comparison'];
  at: Date;
  comparison: Comparison;
}

interface NotRun {
  side: 'base' | 'head';
  step: string;
  says: string;
}

const MARKED_AS_A_STATIC_COPY = 'data-stage="static"';
const WRITTEN_BY_AN_EARLIER_COPY = ['index.html', 'page', 'data'];
const ARTIFACTS_THE_PAGE_SHOWS = new Set(['screenshot', 'input']);
const COMPARISONS = [
  ['whole', 'latest.json'],
  ['partial', 'latest-partial.json'],
] as const;

const shortHash = (text: string | Buffer): string =>
  createHash('sha256').update(text).digest('hex').slice(0, 16);

export const headWords = (head: CheckoutInfo): string =>
  `${head.commit ? head.commit.slice(0, 8) : (head.ref ?? path.basename(head.path))}${head.dirty ? ' + changes' : ''}`;

export const baseWords = (base: CheckoutInfo): string =>
  `${base.ref ?? base.path}${base.commit ? `@${base.commit.slice(0, 8)}` : ''}`;

function chosenComparison(m: Manifest, head: string, base: BaseAsked): Chosen {
  const found: Chosen[] = [];
  let unreadable: string | null = null;
  let ofAnother = false;
  for (const [kind, name] of COMPARISONS) {
    const file = path.join(stateDir(m.dir), 'compare', name);
    if (!existsSync(file)) continue;
    let read: unknown;
    try {
      read = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      unreadable ??= `${file} isn't JSON`;
      continue;
    }
    const invalid = validate('comparison', read);
    if (invalid.length > 0) {
      unreadable ??= `${file} isn't a comparison Rehearse can read (${invalid[0]!.says})`;
      continue;
    }
    if (!ofThisHeadAndBase(read as Comparison, head, base)) {
      ofAnother = true;
      continue;
    }
    found.push({ kind, at: statSync(file).mtime, comparison: read as Comparison });
  }
  const newest = found.sort((a, b) => b.at.getTime() - a.at.getTime())[0];
  if (newest) return newest;
  throw new RehearseError(
    'no_comparison',
    unreadable
      ? `${unreadable}: run rehearse compare again.`
      : ofAnother
        ? `The latest comparison isn't of this checkout with ${base.ref}: run rehearse compare --base ${base.ref} here, or give --static the --base it compared with.`
        : 'There is no comparison to copy yet: run rehearse compare first, then rehearse stage --static again.',
  );
}

function builtPage(page: string): string {
  const html = path.join(page, 'index.html');
  if (!existsSync(path.join(page, 'main.js')) || !existsSync(html))
    throw new RehearseError('stage', "The stage's page isn't built: run pnpm build in Rehearse.");
  return readFileSync(html, 'utf8')
    .replace('<html ', `<html ${MARKED_AS_A_STATIC_COPY} `)
    .replace(/\b(href|src)="(?![a-z]+:)/g, '$1="page/');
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

function artifactsToPublish(m: Manifest, c: Comparison, placed: (text: string) => string) {
  const publishable = publishableFrom({
    state: stateDir(m.dir),
    checkouts: [c.head.checkout.path, c.base.checkout.path],
  });
  const copies = new Map<string, Publish>();
  const published = (a: Artifact): Artifact[] => {
    if (!ARTIFACTS_THE_PAGE_SHOWS.has(a.kind)) return [];
    const real = publishable(a.path);
    if (!real) return [];
    const name = path.basename(a.path);
    const image = anImage(name, real);
    if (a.kind === 'screenshot' && !image) return [];
    let copy = copies.get(real);
    if (!copy) {
      const bytes = image ? null : textScrubbed(readFileSync(real), placed);
      copy = {
        to: `data/files/${shortHash(bytes ?? readFileSync(real))}/${image ? name : asPlainText(name)}`,
        bytes,
      };
      copies.set(real, copy);
    }
    return [{ ...a, path: copy.to, ...(!image && { name }) }];
  };
  return { published, copies };
}

const TREES_HIDE_SECRETS_FROM: Readonly<Record<string, number>> = { flow: 4, piece: 3 };

function takenBeforeSecretsWereHidden(ob: Observation): boolean {
  const kind = ob.scenario.kind;
  const from = TREES_HIDE_SECRETS_FROM[kind];
  if (from === undefined) return false;
  const [runnerKind, version] = (ob.runner ?? '').split('/');
  return runnerKind !== kind || !(Number(version) >= from);
}

function readObservation(file: string | null | undefined): Observation | null {
  if (!file || !existsSync(file)) return null;
  let read: unknown;
  try {
    read = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new RehearseError('no_comparison', `${file} isn't JSON: run rehearse compare again.`);
  }
  const invalid = validate('observation', read);
  if (invalid.length > 0)
    throw new RehearseError(
      'no_comparison',
      `${file} isn't an observation Rehearse can read (${invalid[0]!.says}): run rehearse compare again.`,
    );
  if (takenBeforeSecretsWereHidden(read as Observation))
    throw new RehearseError(
      'stale_comparison',
      `${file} was taken by a Rehearse that kept secret fields' values in its trees: run rehearse compare again before copying the stage.`,
    );
  return read as Observation;
}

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

export function writeStaticCopy(m: Manifest, dir: string, o: StaticOptions): StaticCopy {
  const { kind, at, comparison: c } = chosenComparison(m, o.head, baseAsked(o.head, o.base, o.cwd));
  const page = o.page ?? BUILT_PAGE;
  const html = builtPage(page);
  const placed = placeholdersFor([
    [m.dir, manifestPlaceholder(m.dir, c.head.checkout.path)],
    [c.base.checkout.path, '{{checkout}}'],
    [c.head.checkout.path, '{{checkout}}'],
  ]);
  const { published, copies } = artifactsToPublish(m, c, placed);
  const shown = (ob: Observation | null) =>
    ob && {
      ok: ob.ok,
      failures: ob.failures,
      broke: ob.broke ?? null,
      observed: ob.observed,
      artifacts: (ob.artifacts ?? []).flatMap(published),
    };
  const notRun = new Map<string, { scenario: ScenarioRef; sides: NotRun[] }>();
  for (const n of c.notRun) {
    const seen = notRun.get(n.scenario.id) ?? { scenario: n.scenario, sides: [] };
    seen.sides.push({ side: n.side, step: n.step, says: n.says });
    notRun.set(n.scenario.id, seen);
  }
  const each: { scenario: ScenarioRef; entry: Compared | null; sides: NotRun[] }[] = [
    ...c.scenarios.map((e) => ({ scenario: e.scenario, entry: e, sides: [] })),
    ...[...notRun.values()].map((n) => ({ scenario: n.scenario, entry: null, sides: n.sides })),
  ];
  const details = each.map(({ scenario, entry, sides }) => {
    const base = readObservation(entry?.observations?.base);
    const head = readObservation(entry?.observations?.head);
    return {
      data: `data/scenarios/${shortHash(scenario.id)}.json`,
      row: { ...shownRef(scenario), verdict: entry?.verdict ?? null },
      detail: {
        v: 1,
        scenario: { ...shownRef(scenario), world: head?.world ?? null, person: head?.person ?? null },
        spec: null,
        ...placed({
          comparison: entry && shownComparison(entry),
          base: shown(base),
          head: shown(head),
          notRun: sides,
        }),
        tries: [],
      },
    };
  });
  const index = {
    v: 1,
    head: {
      path: '{{checkout}}',
      ref: c.head.checkout.ref,
      commit: c.head.checkout.commit,
      dirty: c.head.checkout.dirty,
    },
    base: { ref: c.base.checkout.ref, commit: c.base.checkout.commit },
    line: placed(c.line),
    comparedAt: at.toISOString(),
    comparison: kind,
    scenarios: details.map((d) => ({ ...d.row, data: d.data })),
    people: [],
    person: null,
    worlds: [],
    world: null,
  };

  readiedFolder(dir);
  cpSync(page, path.join(dir, 'page'), {
    recursive: true,
    filter: (from) => from !== path.join(page, 'index.html'),
  });
  writeFileSync(path.join(dir, 'index.html'), html);
  mkdirSync(path.join(dir, 'data', 'scenarios'), { recursive: true });
  for (const d of details) writeFileSync(path.join(dir, d.data), `${JSON.stringify(d.detail)}\n`);
  writeFileSync(path.join(dir, 'data', 'index.json'), `${JSON.stringify(index)}\n`);
  for (const [real, copy] of copies) {
    mkdirSync(path.dirname(path.join(dir, copy.to)), { recursive: true });
    if (copy.bytes) writeFileSync(path.join(dir, copy.to), copy.bytes);
    else copyFileSync(real, path.join(dir, copy.to));
  }
  return {
    v: 1,
    dir,
    comparison: kind,
    comparedAt: at.toISOString(),
    base: c.base.checkout,
    head: c.head.checkout,
    line: c.line,
    scenarios: details.length,
    artifacts: copies.size,
  };
}
