import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  clip,
  jsonDifferences,
  noCounts,
  setAsideJson,
  setAsideText,
  textDifferences,
  type AsideCounts as Counts,
  type Difference,
  type Rules,
} from '../../compare/index.ts';
import { sh, tail } from '../../exec.ts';
import { fill, fillEnv, hashOf, readYaml } from '../../manifest/index.ts';
import { scrub, scrubDeep } from '../../people/index.ts';
import { validate } from '../../schema.ts';
import { registerReader, type Scenario } from '../../scenarios/index.ts';
import { registerRunner, type Failure, type Ran } from '../kind.ts';
import {
  entryLayout,
  isUtf8WithoutNul,
  parseDelimited,
  parseFixed,
  readZip,
  type Column,
} from './layouts.ts';

type Layout = 'csv' | 'tsv' | 'json' | 'lines' | 'fixed' | 'zip';

export interface OutputSpec {
  file: string;
  layout: Layout;
  header?: boolean;
  columns?: (string | Column)[];
  unordered?: boolean;
  entries?: Record<string, string>;
}

export interface FileSpec {
  name: string;
  describe?: string;
  world?: string;
  person?: string;
  services?: string[];
  covers?: string[];
  contract?: boolean;
  input?: { file?: string; command?: string; name?: string };
  run: string;
  cwd?: string;
  env?: Record<string, string | number | boolean>;
  timeout?: number;
  output: OutputSpec | OutputSpec[];
  setAside?: { columns?: string[]; keys?: string[]; values?: string[]; keep?: string[] };
}

export interface Output {
  file: string;
  layout: string;
  columns?: string[];
  rows?: string[][];
  lines?: string[];
  json?: unknown;
  entries?: Output[];
}

export const outputsOf = (spec: FileSpec): OutputSpec[] =>
  Array.isArray(spec.output) ? spec.output : [spec.output];

registerReader({
  kind: 'file',
  read(f, text, ctx) {
    const read = readYaml(text, f.file);
    const invalid = validate('file-scenario', read.value);
    if (invalid.length) {
      const first = invalid[0]!;
      const line = read.lineOf(first.at, first.key);
      throw Object.assign(new Error(first.says), { says: first.says, ...(line !== undefined && { line }) });
    }
    const spec = read.value as FileSpec;
    let input = '';
    if (spec.input?.file) {
      const at = path.resolve(path.dirname(f.abs), spec.input.file);
      if (existsSync(at) && statSync(at).isFile())
        input = createHash('sha256').update(readFileSync(at)).digest('hex');
    }
    const m = ctx.manifest;
    return [
      {
        id: f.file,
        kind: 'file',
        name: spec.name,
        file: f.file,
        abs: f.abs,
        line: null,
        from: f.from,
        area: ctx.area,
        definition: hashOf({ spec, input }),
        world: spec.world ?? m.defaults.world,
        person: spec.person ?? m.defaults.person,
        service: spec.services?.[0] ?? null,
        covers: [...f.covers, ...(spec.covers ?? [])],
        ...(spec.contract === true && { contract: true }),
        spec,
      } satisfies Scenario,
    ];
  },
});

function columnsOf(o: OutputSpec, header: string[] | null, width: number): string[] {
  if (header) return header;
  const given = (o.columns ?? []).map((c) => (typeof c === 'string' ? c : c.name));
  return Array.from({ length: Math.max(width, given.length) }, (_, i) => given[i] ?? `column ${i + 1}`);
}

function readDelimited(text: string, o: OutputSpec, layout: 'csv' | 'tsv', file: string): Output {
  const rows = parseDelimited(text, layout === 'csv' ? ',' : '\t');
  const header = o.header === false ? null : (rows.shift() ?? []);
  const width = Math.max(0, ...rows.map((r) => r.length));
  return { file, layout, columns: columnsOf(o, header, width), rows };
}

function readText(data: Buffer, layout: string, o: OutputSpec, file: string): Output {
  if (!isUtf8WithoutNul(data))
    return {
      file,
      layout: 'lines',
      lines: [
        `(binary: ${data.length} bytes, sha256 ${createHash('sha256').update(data).digest('hex').slice(0, 16)})`,
      ],
    };
  const text = data.toString('utf8');
  switch (layout) {
    case 'csv':
    case 'tsv':
      return readDelimited(text, o, layout, file);
    case 'json':
      try {
        return { file, layout, json: JSON.parse(text) as unknown };
      } catch {
        return { file, layout: 'lines', lines: text.split(/\r?\n/) };
      }
    case 'fixed': {
      const columns = (o.columns ?? []).filter((c): c is Column => typeof c === 'object');
      return { file, layout, columns: columns.map((c) => c.name), rows: parseFixed(text, columns) };
    }
    default:
      return { file, layout: 'lines', lines: text.replace(/\r?\n$/, '').split(/\r?\n/) };
  }
}

function readEntry(name: string, data: Buffer, layouts: Readonly<Record<string, string>>): Output {
  const layout = entryLayout(name, layouts);
  if (layout === 'skip') return { file: name, layout: 'skip' };
  if (layout === 'zip') {
    try {
      return {
        file: name,
        layout: 'zip',
        entries: readZip(data).map((e) => readEntry(`${name}!${e.name}`, e.data, layouts)),
      };
    } catch (error) {
      return { file: name, layout: 'lines', lines: [`(not read as a zip: ${(error as Error).message})`] };
    }
  }
  return readText(data, layout, { file: name, layout: 'lines' }, name);
}

function readOutput(at: string, o: OutputSpec, name: string): Output {
  if (!existsSync(at) || !statSync(at).isFile()) return { file: name, layout: 'missing' };
  const data = readFileSync(at);
  if (o.layout !== 'zip') return readText(data, o.layout, o, name);
  try {
    const entries = readZip(data).map((e) => readEntry(e.name, e.data, o.entries ?? {}));
    return { file: name, layout: 'zip', entries };
  } catch (error) {
    return { file: name, layout: 'lines', lines: [`(not read as a zip: ${(error as Error).message})`] };
  }
}

const idOf = (id: string) => createHash('sha256').update(id).digest('hex').slice(0, 12);

async function runOne(
  s: Scenario,
  ctx: Parameters<Parameters<typeof registerRunner>[0]['run']>[1],
): Promise<Ran> {
  const spec = s.spec as FileSpec;
  const dir = path.join(ctx.keep, `file-${idOf(s.id)}`);
  const inDir = path.join(dir, 'in');
  const outDir = path.join(dir, 'out');
  mkdirSync(inDir, { recursive: true });
  mkdirSync(outDir, { recursive: true });
  const person = ctx.as ?? s.person;
  const token = person ? ctx.tokens[person] : undefined;
  const here = path.dirname(s.abs);
  const vars: Record<string, string> = {
    ...ctx.variables,
    checkout: ctx.checkout,
    manifest: ctx.manifest.dir,
    here,
    output: outDir,
    ...(ctx.world !== null && { world: ctx.world }),
    ...(person && { person }),
    ...(token && { token }),
  };
  const failures: Failure[] = [];
  let input = '';
  if (spec.input?.file) input = path.resolve(here, fill(spec.input.file, vars));
  else if (spec.input?.command) input = path.join(inDir, spec.input.name ?? 'input');
  vars.input = input;
  const env = {
    ...fillEnv(Object.fromEntries(Object.entries(spec.env ?? {}).map(([k, v]) => [k, String(v)])), vars),
    REHEARSE_INPUT: input,
    REHEARSE_OUTPUT: outDir,
    ...(token && { REHEARSE_TOKEN: token }),
  };
  const cwd = spec.cwd ? path.resolve(ctx.checkout, spec.cwd) : ctx.checkout;
  const timeoutMs = Math.round((spec.timeout ?? 120) * 1000);
  let log = '';
  if (spec.input?.command) {
    const made = await sh(fill(spec.input.command, vars), { cwd, env, timeoutMs });
    log += `${made.stdout}${made.stderr}`;
    if (made.code !== 0)
      failures.push({
        text: `input: ${spec.input.command}`,
        expected: 'exit 0',
        got: made.timedOut ? 'timed out' : `exit ${made.code}: ${tail(made.stderr || made.stdout)}`,
      });
  }
  let exit: number | null = null;
  if (failures.length === 0) {
    const ran = await sh(fill(spec.run, vars), { cwd, env, timeoutMs });
    exit = ran.code;
    log += `${ran.stdout}${ran.stderr}`;
    if (ran.code !== 0)
      failures.push({
        text: `run: ${spec.run}`,
        expected: 'exit 0',
        got: ran.timedOut ? 'timed out' : `exit ${ran.code}: ${tail(ran.stderr || ran.stdout)}`,
      });
  }
  const outputs = outputsOf(spec).map((o) => {
    const name = fill(o.file, vars);
    const at = path.isAbsolute(name) ? name : path.join(outDir, name);
    const read = readOutput(at, o, path.isAbsolute(name) ? path.relative(ctx.checkout, name) : name);
    if (read.layout === 'missing')
      failures.push({ text: `output: ${o.file}`, expected: 'a file', got: 'nothing was written there' });
    else if (path.isAbsolute(name)) cpSync(at, path.join(outDir, path.basename(name)));
    return read;
  });
  const tokens = ctx.tokens;
  return {
    ok: failures.length === 0,
    failures: failures.map((f) => ({ ...f, got: f.got === null ? null : scrub(f.got, tokens) })),
    observed: {
      kind: 'file',
      exit,
      log: scrub(tail(log, 20, 4000), tokens),
      outputs: scrubDeep(outputs, tokens),
    },
    artifacts: [
      { kind: 'output', path: outDir, label: 'Output folder' },
      ...(input ? [{ kind: 'input', path: input, label: 'Input' }] : []),
    ],
    broke: null,
  };
}

const rulesFor = (rules: Rules, spec: FileSpec, o: Output, outputs: OutputSpec[]): Rules => ({
  ...rules,
  keys: [...rules.keys, ...(spec.setAside?.keys ?? []).map((k) => new RegExp(k))],
  values: [...rules.values, ...(spec.setAside?.values ?? []).map((v) => new RegExp(v))],
  keep: [...rules.keep, ...(spec.setAside?.keep ?? [])],
  unordered: rules.unordered || (outputs.find((x) => x.file === o.file)?.unordered ?? false),
});

function compareRows(
  a: Output,
  b: Output,
  rules: Rules,
  counts: Counts,
  skip: ReadonlySet<string>,
  label: string,
): Difference[] {
  const diffs: Difference[] = [];
  const ac = a.columns ?? [];
  const bc = b.columns ?? [];
  if (JSON.stringify(ac) !== JSON.stringify(bc))
    diffs.push({ path: `${label} columns`, base: clip(ac), head: clip(bc), count: 1 });
  const cell = (v: string | undefined, column: string, tally: Counts) =>
    v === undefined
      ? undefined
      : rules.keep.includes(column)
        ? v
        : setAsideText(v, { ...rules, keep: [] }, tally);
  const prepared = (o: Output, cols: string[], tally: Counts) => {
    const rows = (o.rows ?? []).map((r) => cols.map((c, i) => cell(r[i], c, tally)));
    if (!rules.unordered) return rows;
    const sorted = [...rows].sort((x, y) => (JSON.stringify(x) < JSON.stringify(y) ? -1 : 1));
    if (sorted.some((r, i) => r !== rows[i])) tally.order += 1;
    return sorted;
  };
  const ar = prepared(a, ac, noCounts());
  const br = prepared(b, bc, counts);
  if (ar.length !== br.length)
    diffs.push({
      path: `${label} rows`,
      base: String(ar.length),
      head: String(br.length),
      count: Math.abs(ar.length - br.length),
    });
  const names = [...new Set([...bc, ...ac])];
  const byColumn = new Map<string, Difference>();
  for (let r = 0; r < Math.min(ar.length, br.length); r += 1)
    for (const name of names) {
      if (skip.has(name)) continue;
      const x = ar[r]![ac.indexOf(name)];
      const y = br[r]![bc.indexOf(name)];
      if (x === y) continue;
      const n = (bc.includes(name) ? bc.indexOf(name) : ac.indexOf(name)) + 1;
      const key = `${label} column ${n} "${name}"`;
      const known = byColumn.get(key);
      if (known) known.count += 1;
      else byColumn.set(key, { path: key, base: clip(x), head: clip(y), count: 1 });
    }
  return [...diffs, ...byColumn.values()];
}

function compareOutput(
  a: Output,
  b: Output,
  rules: Rules,
  counts: Counts,
  skip: ReadonlySet<string>,
  label: string,
): Difference[] {
  if (a.layout !== b.layout) return [{ path: `${label} layout`, base: a.layout, head: b.layout, count: 1 }];
  switch (a.layout) {
    case 'missing':
    case 'skip':
      return [];
    case 'csv':
    case 'tsv':
    case 'fixed':
      return compareRows(a, b, rules, counts, skip, label);
    case 'json':
      return jsonDifferences(
        setAsideJson(a.json, rules, noCounts()),
        setAsideJson(b.json, rules, counts),
        `${label} $`,
      );
    case 'zip': {
      const diffs: Difference[] = [];
      const names = [...new Set([...(a.entries ?? []), ...(b.entries ?? [])].map((e) => e.file))].sort();
      for (const name of names) {
        const x = a.entries?.find((e) => e.file === name);
        const y = b.entries?.find((e) => e.file === name);
        const outermostArchive = label.split('!')[0];
        const at = `${outermostArchive}!${name}`;
        if (!x || !y)
          diffs.push({ path: at, base: x ? 'there' : '(absent)', head: y ? 'there' : '(absent)', count: 1 });
        else diffs.push(...compareOutput(x, y, rules, counts, skip, at));
      }
      return diffs;
    }
    default:
      return textDifferences(
        (a.lines ?? []).map((l) => setAsideText(l, rules, noCounts())).join('\n'),
        (b.lines ?? []).map((l) => setAsideText(l, rules, counts)).join('\n'),
        label,
      );
  }
}

registerRunner({
  kind: 'file',
  version: 'file/2',
  services: (s) => (s.spec as FileSpec).services ?? [],
  async run(scenarios, ctx) {
    const out = new Map<string, Ran>();
    for (const s of scenarios) out.set(s.id, await runOne(s, ctx));
    return out;
  },
  compare(base, head, rules, counts, s) {
    const spec = s.spec as FileSpec;
    const skip = new Set(spec.setAside?.columns ?? []);
    const diffs: Difference[] = [];
    if (base.exit !== head.exit)
      diffs.push({ path: 'exit', base: String(base.exit), head: String(head.exit), count: 1 });
    const a = (base.outputs ?? []) as Output[];
    const b = (head.outputs ?? []) as Output[];
    for (const name of new Set([...a, ...b].map((o) => o.file))) {
      const x = a.find((o) => o.file === name);
      const y = b.find((o) => o.file === name);
      if (!x || !y) {
        diffs.push({
          path: name,
          base: x ? x.layout : '(absent)',
          head: y ? y.layout : '(absent)',
          count: 1,
        });
        continue;
      }
      diffs.push(...compareOutput(x, y, rulesFor(rules, spec, x, outputsOf(spec)), counts, skip, name));
    }
    return diffs;
  },
});
