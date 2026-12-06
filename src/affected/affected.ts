import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { sh, tail } from '../exec.ts';
import type { Manifest } from '../manifest/index.ts';
import {
  packageDirOf,
  packageNameOf,
  findFiles,
  matches,
  toPosix,
  type Scenario,
} from '../scenarios/index.ts';
import { validate } from '../schema.ts';

interface Pkg {
  dir: string;
  name: string;
  deps: string[];
}

export function workspaceOf(root: string): Pkg[] {
  let globs: string[] = [];
  try {
    const ws = parse(readFileSync(path.join(root, 'pnpm-workspace.yaml'), 'utf8')) as {
      packages?: string[];
    } | null;
    globs = ws?.packages ?? [];
  } catch {
    try {
      const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as {
        workspaces?: string[] | { packages?: string[] };
      };
      globs = Array.isArray(pkg.workspaces) ? pkg.workspaces : (pkg.workspaces?.packages ?? []);
    } catch {
      globs = [];
    }
  }
  const dirs = findFiles(
    root,
    globs.filter((g) => !g.startsWith('!')).map((g) => `${g.replace(/\/+$/, '')}/package.json`),
  ).map((f) => path.dirname(f));
  return dirs.map((dir) => {
    const pkg = JSON.parse(readFileSync(path.join(root, dir, 'package.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    const deps = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].flatMap(
      (k) => Object.keys((pkg[k] as Record<string, string> | undefined) ?? {}),
    );
    return { dir, name: typeof pkg.name === 'string' ? pkg.name : dir, deps };
  });
}

function dependentsDirectlyOrNotOf(pkgs: readonly Pkg[], name: string): Set<string> {
  const out = new Set<string>();
  const queue = [name];
  while (queue.length) {
    const at = queue.shift()!;
    for (const p of pkgs)
      if (p.deps.includes(at) && !out.has(p.name)) {
        out.add(p.name);
        queue.push(p.name);
      }
  }
  return out;
}

export interface Reached {
  scenario: Scenario;
  reachedBy: string[];
}

export interface Affected {
  by: 'all' | 'graph' | 'packages';
  graph: string | null;
  files: string[];
  inert: string[];
  said: string | null;
  reached: Reached[];
}

const ASHLAR_IN_THE_CHECKOUT = 'node_modules/.bin/ashlar';

export function graphCommand(m: Manifest, checkout: string): string | null {
  if (m.affected.graph) return m.affected.graph;
  const config = ['ts', 'mts', 'js', 'mjs', 'json'].some((ext) =>
    existsSync(path.join(checkout, `ashlar.config.${ext}`)),
  );
  if (!config) return null;
  if (existsSync(path.join(checkout, ASHLAR_IN_THE_CHECKOUT))) return `${ASHLAR_IN_THE_CHECKOUT} dependents`;
  const onPath = (process.env.PATH ?? '')
    .split(path.delimiter)
    .filter(Boolean)
    .some((dir) => existsSync(path.join(dir, 'ashlar')));
  return onPath ? 'ashlar dependents' : null;
}

const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

interface GraphRead {
  dependents: Record<string, string[]>;
  unknown: string[];
}

type WhyItCouldNot = string;

async function dependentsFromGraph(
  command: string,
  checkout: string,
  files: readonly string[],
): Promise<GraphRead | WhyItCouldNot> {
  const ran = await sh(`${command} ${files.map(quote).join(' ')} --json`, {
    cwd: checkout,
    timeoutMs: 120_000,
  });
  if (ran.code !== 0)
    return `\`${command}\` failed (exit ${ran.code}${ran.stderr ? `: ${tail(ran.stderr)}` : ''})`;
  let out: unknown;
  try {
    out = JSON.parse(ran.stdout);
  } catch {
    return `\`${command}\` didn't print JSON`;
  }
  const invalid = validate('dependents', out);
  if (invalid.length)
    return `\`${command}\` printed something other than schema/v1/dependents: ${invalid[0]!.says}`;
  const read = out as { dependents: Record<string, string[]>; unknown?: string[] };
  return { dependents: read.dependents, unknown: read.unknown ?? [] };
}

export async function affected(
  m: Manifest,
  checkout: string,
  given: readonly string[],
  scenarios: readonly Scenario[],
): Promise<Affected> {
  const files = [
    ...new Set(given.map((f) => toPosix(path.relative(checkout, path.resolve(checkout, f))))),
  ].sort();
  const neverInert = new Set([
    toPosix(path.relative(checkout, m.file)),
    ...scenarios.map((s) =>
      toPosix(path.relative(checkout, path.resolve(s.from === 'manifest' ? m.dir : checkout, s.file))),
    ),
  ]);
  const inert = files.filter((f) => !neverInert.has(f) && matches(f, m.affected.inert));
  const pkgs = workspaceOf(checkout);
  const graph = graphCommand(m, checkout);
  let said: string | null = null;
  let graphRead: GraphRead | null = null;
  if (graph) {
    const read = await dependentsFromGraph(graph, checkout, files);
    if (typeof read === 'string')
      said = `${read}, so Rehearse took the touched packages and the packages that depend on them.`;
    else graphRead = read;
  } else
    said =
      'No import graph is here (no Ashlar, no affected.graph), so Rehearse took the touched packages and the packages that depend on them.';
  const jsOnly =
    pkgs.length === 0
      ? 'No JavaScript workspace is here, and v1 reads workspace links for JavaScript packages only.'
      : 'v1 reads workspace links for JavaScript packages only: other languages’ packages count as folders.';
  const pkgOf = (file: string): { dir: string; name: string } | null => {
    const dir = packageDirOf(checkout, file);
    if (!dir || path.resolve(dir) === path.resolve(checkout)) return null;
    const rel = toPosix(path.relative(checkout, dir));
    return { dir: rel, name: packageNameOf(dir) ?? rel };
  };
  const reached: Reached[] = [];
  for (const s of scenarios) {
    const why = new Set<string>();
    const own = s.from === 'checkout' ? pkgOf(s.file) : null;
    const serviceCwd = s.service ? m.services[s.service]?.cwd : null;
    const servicePkg = serviceCwd ? pkgOf(`${serviceCwd}/package.json`) : null;
    if (s.from === 'manifest' && s.covers.length === 0)
      why.add('it is read beside the manifest and says nothing of what it covers');
    const applyCoveringRule = (
      r: string,
      through: string | null,
      withDependents: boolean,
      graphHolds = false,
    ) => {
      const via = through && through !== r ? `, which depends on ${through}` : '';
      if (s.from === 'checkout' && r === s.file)
        why.add(
          through && through !== r ? `it depends on ${through}, directly or not` : 'its own file changed',
        );
      if (s.covers.length && matches(r, s.covers)) why.add(`it covers ${r}${via}`);
      const p = pkgOf(r);
      if (!p) {
        if (!graphHolds && (!through || through === r) && !inert.includes(r))
          why.add(`${r} is outside every package, so it reaches every scenario`);
        return;
      }
      for (const [mine, label] of [
        [own, 'it is'],
        [servicePkg, 'its service is'],
      ] as const) {
        if (!mine) continue;
        if (mine.dir === p.dir)
          why.add(`${label} in ${p.name}, which the change ${via ? `reaches (${r}${via})` : 'touches'}`);
        else if (withDependents && dependentsDirectlyOrNotOf(pkgs, p.name).has(mine.name))
          why.add(`${label} in ${mine.name}, which depends on ${p.name}`);
      }
    };
    for (const f of files) {
      if (graphRead && !graphRead.unknown.includes(f) && f in graphRead.dependents) {
        applyCoveringRule(f, null, false, true);
        for (const r of graphRead.dependents[f] ?? []) applyCoveringRule(r, f, false, true);
      } else applyCoveringRule(f, null, true);
    }
    if (why.size) reached.push({ scenario: s, reachedBy: [...why] });
  }
  const unknown = graphRead?.unknown.filter((f) => files.includes(f)) ?? [];
  const howItReached = graphRead
    ? unknown.length
      ? `The graph doesn't hold ${unknown.join(', ')}: for ${unknown.length === 1 ? 'it' : 'those'}, Rehearse took the package and the packages that depend on it.`
      : null
    : [said, jsOnly].filter(Boolean).join(' ') || null;
  const inertSaid = inert.length
    ? `${inert.length === 1 ? `${inert[0]} is` : `${inert.length} files (${inert.join(', ')}) are`} outside every package but change no behaviour, so ${inert.length === 1 ? 'it reaches' : 'they reach'} only what covers ${inert.length === 1 ? 'it' : 'them'} or what the graph says (affected.inert).`
    : null;
  return {
    by: graphRead ? 'graph' : 'packages',
    graph: graphRead ? graph : null,
    files,
    inert,
    said: [howItReached, inertSaid].filter(Boolean).join(' ') || null,
    reached,
  };
}
