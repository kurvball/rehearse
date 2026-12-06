// Writes the CLI and JSON contract reference pages from the code and the schemas, so they can't drift from them:
//
//   reference/cli.mdx   from each command's definition (src/commands/*.ts: name, summary, usage, spec), the global
//                       flags in src/cli.ts, and the hand-written parts in docs/reference/cli/;
//   reference/json.mdx  from schema/v1/*.schema.json (titles, descriptions, fields), schema/v1/samples/, and the
//                       hand-written parts in docs/reference/json/.
//
// The hand-written parts hold what the code doesn't: what each flag and field does when the code doesn't say,
// defaults, the version each entry was added in, real examples and the exit codes. The generator refuses, and the
// docs build fails, when a part and the code disagree: a flag or field with no words, or words for one that is gone.
//
//   node scripts/generate.ts
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { main, USAGE } from '../../src/cli.ts';
import { GLOBAL_BARE, GLOBAL_VALUED } from '../../src/commands/command.ts';
import { COMMANDS } from '../../src/commands/index.ts';
import { synopsis, type Flag } from '../../src/commands/synopsis.ts';
import { SCHEMAS } from '../../src/schema.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DOCS = fileURLToPath(new URL('../', import.meta.url));
const CONTENT = join(DOCS, 'src', 'content', 'docs');
const PARTS = join(DOCS, 'reference');
const EDIT = 'https://github.com/kurvball/rehearse/tree/main/docs/reference';

const problems: string[] = [];
const problem = (where: string, says: string) => problems.push(`${where}: ${says}`);

// ---------------------------------------------------------------------------------------------------------------
// Hand-written parts: Markdown with YAML frontmatter.

interface Part {
  file: string;
  data: Record<string, unknown>;
  body: string;
}

function part(folder: string, name: string): Part {
  const file = join(PARTS, folder, `${name}.md`);
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    problem(`docs/reference/${folder}/${name}.md`, 'is missing: write it.');
    return { file, data: {}, body: '' };
  }
  const front = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  const data = (front ? parseYaml(front[1]!) : {}) as Record<string, unknown> | null;
  return { file, data: data ?? {}, body: (front ? text.slice(front[0].length) : text).trim() };
}

const where = (p: Part) => p.file.slice(DOCS.length - 'docs/'.length);
const rec = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

// The versions an entry may say it was added in: each release CHANGELOG.md has, and unreleased.
const RELEASED = new Set(
  [...readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8').matchAll(/^## \[?(\d+\.\d+\.\d+)\]?/gm)].map(
    (m) => m[1]!,
  ),
);

function since(p: Part, entry: string, value: unknown): string {
  const v = value === undefined || value === null ? null : String(value);
  if (v === null) {
    problem(where(p), `${entry} needs “added”: the version it arrived in, or unreleased.`);
    return '<Since v="unreleased" />';
  }
  if (v !== 'unreleased' && !RELEASED.has(v))
    problem(where(p), `${entry} says it was added in ${v}, which CHANGELOG.md has no section for.`);
  return `<Since v="${v}" />`;
}

/** Sets each marker line of a part's body, such as `<!-- generated: commands -->`, to what was generated for it. */
function placed(p: Part, blocks: Record<string, string>): string {
  const used = new Set<string>();
  const out = p.body.replace(/^<!-- generated: ([a-z ]+) -->$/gm, (whole, name: string) => {
    if (!(name in blocks)) {
      problem(where(p), `has a marker for “${name}”, which the generator doesn't write.`);
      return whole;
    }
    used.add(name);
    return blocks[name]!;
  });
  for (const name of Object.keys(blocks))
    if (!used.has(name)) problem(where(p), `needs the marker <!-- generated: ${name} --> where it goes.`);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Words from the code, made safe for MDX: commands, flags, placeholders, paths and {shapes} in code formatting.

const NAMES = COMMANDS.map((c) => c.name).join('|');
const CODE = new RegExp(
  [
    String.raw`\brehearse (?:${NAMES})(?: --[a-z][a-z-]*)*`,
    String.raw`\bashlar dependents <[^>\s]+> --json`,
    String.raw`\{\{[^{}]+\}\}`,
    String.raw`\{[^{}]*\}`,
    String.raw`\[\][^\s,.;:)]*`,
    String.raw`(?:\.rehearse|schema|apps|packages)/[\w./*<>-]+[\w*/>]`,
    String.raw`(?:[\w.-]*<[^>\s]+>)+[\w.-]*`,
    String.raw`--[a-z][a-z-]*`,
    String.raw`\$[A-Z][A-Z_]+`,
    String.raw`\b[\w-]+\.(?:yaml|jsonl|json)\b`,
    String.raw`\*\.[a-z.]+[a-z]`,
  ].join('|'),
  'g',
);

function coded(words: string): string {
  const escaped = (plain: string) => plain.replace(/[{}<>]/g, (c) => `\\${c}`);
  return words
    .split(/(`[^`]*`)/)
    .map((piece, i) => {
      if (i % 2 === 1) return piece;
      let out = '';
      let at = 0;
      for (const m of piece.matchAll(CODE)) {
        out += `${escaped(piece.slice(at, m.index))}\`${m[0]}\``;
        at = m.index + m[0].length;
      }
      return out + escaped(piece.slice(at));
    })
    .join('');
}

const cell = (words: string) => words.replace(/\|/g, '\\|').replace(/\n+/g, ' ');

function table(head: string[], rows: string[][]): string {
  return [
    `| ${head.join(' | ')} |`,
    `| ${head.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${row.map(cell).join(' | ')} |`),
  ].join('\n');
}

/** What a part's “json” says for a command that prints no JSON object, such as one that speaks a protocol on stdout. */
const NO_JSON = 'none';

const fence = (title: string, lang: string, body: string) =>
  `\`\`\`${lang} title="${title}"\n${body.replace(/\n+$/, '')}\n\`\`\``;

function page(front: Record<string, string>, imports: string[], source: string, body: string): string {
  return [
    '---',
    ...Object.entries(front).map(([key, value]) => `${key}: ${JSON.stringify(value)}`),
    '---',
    '',
    ...imports,
    '',
    `{/* Generated by docs/scripts/generate.ts from ${source}. Edit those: this file is written again at every docs build. */}`,
    '',
    body.trim(),
    '',
  ].join('\n');
}

function write(path: string, contents: string): void {
  const file = join(CONTENT, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, contents);
}

// ---------------------------------------------------------------------------------------------------------------
// The CLI page.

/** The Type and default cell of a word or flag: its type, then its default when the part names one. */
const typed = (type: string, data: Record<string, unknown>) =>
  text(data.default) ? `${type}; default ${text(data.default)}` : type;

function typeOfFlag(flag: Flag): string {
  if (!flag.value) return 'switch';
  return `\`${flag.value}\`${flag.repeatable ? ', repeatable' : ''}`;
}

function commandSection(name: string, help: string, p: Part): string {
  const command = COMMANDS.find((c) => c.name === name)!;
  const flagsData = rec(p.data.flags);
  const wordsData = rec(p.data.words);
  const out: string[] = [
    `## ${name}`,
    '',
    since(p, `rehearse ${name}`, p.data.added),
    '',
    coded(command.summary),
    '',
  ];
  out.push(
    `\`rehearse ${name} --help\` prints how to use it.`,
    '',
    fence('Terminal', 'text', `$ rehearse ${name} --help\n${help}`),
    '',
  );

  const rows: string[][] = [];
  if (command.steps) {
    const stepsData = rec(p.data.steps);
    const lines = command.usage.split('\n').filter((l) => new RegExp(`^\\s+rehearse ${name} [a-z]`).test(l));
    const stepRows: string[][] = [];
    const flagsSeen: Flag[] = [];
    const first = synopsis(command.usage.split('\n')[0]!, (flag) => command.spec.valued.includes(flag));
    const ownWords = first.words.filter((w) => w.name !== 'step');
    const standsAlone = !first.words.some((w) => w.name === 'step');
    const own = [...command.spec.valued, ...command.spec.bare];
    for (const f of standsAlone ? first.flags.filter((f) => own.includes(f.name)) : [])
      if (!flagsSeen.some((s) => s.name === f.name)) flagsSeen.push(f);
    for (const verb of command.steps.verbs) {
      const line = lines.find((l) => l.trim().startsWith(`rehearse ${name} ${verb}`));
      const read = line ? synopsis(line.trim().replace(/\s{2,}.*$/, ''), () => true) : null;
      for (const f of read?.flags ?? []) if (!flagsSeen.some((s) => s.name === f.name)) flagsSeen.push(f);
      const data = rec(stepsData[verb]);
      const takes = read
        ? [...read.words.map((w) => `\`${w.shown}\``), ...read.flags.map((f) => `\`--${f.name}\``)].join(', ')
        : text(data.takes);
      const says = text(data.says);
      if (!says) problem(where(p), `the ${name} step ${verb} needs “says” under steps.`);
      if (!read && !text(data.takes))
        problem(
          where(p),
          `the ${name} step ${verb} isn't in ${name}'s usage, so it needs “takes” under steps.`,
        );
      stepRows.push([
        `\`${verb}\``,
        takes || 'nothing',
        `${says ?? ''} ${since(p, `the step ${verb}`, data.added)}`,
      ]);
    }
    for (const verb of Object.keys(stepsData))
      if (!command.steps.verbs.includes(verb))
        problem(where(p), `describes the ${name} step ${verb}, which ${name} doesn't have.`);
    for (const w of ownWords) {
      const data = rec(wordsData[w.name]);
      const says = text(data.says);
      if (!says) problem(where(p), `the word <${w.name}> needs “says” under words.`);
      rows.push([
        `\`${w.shown}\``,
        typed(w.optional ? 'word' : 'word, required', data),
        `${says ?? ''} ${since(p, `<${w.name}>`, data.added)}`,
      ]);
    }
    for (const word of Object.keys(wordsData))
      if (!ownWords.some((w) => w.name === word))
        problem(where(p), `describes the word <${word}>, which rehearse ${name}'s usage doesn't name.`);
    if (standsAlone)
      out.push(
        `Without a step, it takes the ${ownWords.length ? 'words and flags' : 'flags'} below. With one, it takes one step at a time.`,
        '',
        table(['Step', 'Takes', 'What it does'], stepRows),
        '',
      );
    else out.push(`It takes one step at a time.`, '', table(['Step', 'Takes', 'What it does'], stepRows), '');
    for (const f of flagsSeen) {
      const data = rec(flagsData[f.name]);
      const says = text(data.says);
      if (!says) problem(where(p), `the flag --${f.name} needs “says” under flags.`);
      rows.push([
        `\`--${f.name}\``,
        typed(typeOfFlag(f), data),
        `${says ?? ''} ${since(p, `--${f.name}`, data.added)}`,
      ]);
    }
    for (const flag of Object.keys(flagsData))
      if (!flagsSeen.some((f) => f.name === flag))
        problem(where(p), `describes --${flag}, which no ${name} step takes.`);
    for (const flag of command.spec.valued)
      if (!flagsSeen.some((f) => f.name === flag))
        problem(`src/commands (${name})`, `--${flag} is in the spec but not in the usage.`);
    if (rows.length)
      out.push(
        ownWords.length
          ? `It and its steps take these words and flags.`
          : standsAlone
            ? `It and its steps take these flags.`
            : `The steps take these flags.`,
        '',
        table([ownWords.length ? 'Word or flag' : 'Flag', 'Type and default', 'What it does'], rows),
        '',
      );
  } else {
    const read = synopsis(command.usage.split('\n')[0]!, (flag) => command.spec.valued.includes(flag));
    for (const w of read.words) {
      const data = rec(wordsData[w.name]);
      const says = text(data.says);
      if (!says) problem(where(p), `the word <${w.name}> needs “says” under words.`);
      const type = w.repeating ? 'words' : 'word';
      rows.push([
        `\`${w.shown}\``,
        typed(w.optional ? type : `${type}, required`, data),
        `${says ?? ''} ${since(p, `<${w.name}>`, data.added)}`,
      ]);
    }
    for (const word of Object.keys(wordsData))
      if (!read.words.some((w) => w.name === word))
        problem(where(p), `describes the word <${word}>, which rehearse ${name}'s usage doesn't name.`);
    const own = [...command.spec.valued, ...command.spec.bare];
    const inUsage = read.flags.map((f) => f.name).filter((f) => own.includes(f));
    for (const flag of [...inUsage, ...own.filter((f) => !inUsage.includes(f))]) {
      const shown = read.flags.find((f) => f.name === flag) ?? {
        name: flag,
        value: command.spec.valued.includes(flag) ? '<value>' : null,
        repeatable: false,
      };
      if (!read.flags.some((f) => f.name === flag))
        problem(`src/commands (${name})`, `--${flag} is in the spec but not in the usage.`);
      const data = rec(flagsData[flag]);
      const says = text(data.says);
      if (!says) problem(where(p), `--${flag} needs “says” under flags.`);
      rows.push([
        `\`--${flag}\``,
        typed(typeOfFlag(shown), data),
        `${says ?? ''} ${since(p, `--${flag}`, data.added)}`,
      ]);
    }
    for (const flag of Object.keys(flagsData))
      if (!own.includes(flag)) problem(where(p), `describes --${flag}, which rehearse ${name} doesn't take.`);
    if (rows.length)
      out.push(
        `It takes these words and flags, besides the [flags every command takes](#flags-every-command-takes).`,
        '',
        table(['Word or flag', 'Type and default', 'What it does'], rows),
        '',
      );
    else if (text(p.data.json) === NO_JSON)
      out.push(
        'It takes only the [flags every command takes](#flags-every-command-takes), but `--json`: it prints no JSON object.',
        '',
      );
    else out.push('It takes only the [flags every command takes](#flags-every-command-takes).', '');
  }

  const json = text(p.data.json);
  if (json === NO_JSON) {
    if (!p.body) problem(where(p), `says “json: ${NO_JSON}”, so its body must say what it prints instead.`);
  } else if (!json || !(SCHEMAS as readonly string[]).includes(json))
    problem(
      where(p),
      `“json” must name the schema it prints with --json, one of ${SCHEMAS.join(', ')}, or be ${NO_JSON}.`,
    );
  else out.push(`With \`--json\` it prints one [\`${json}\`](/reference/json/#${json}) object.`, '');
  if (p.body) out.push(p.body, '');
  return out.join('\n');
}

async function cli(): Promise<string> {
  const top = part('cli', '_page');
  const ctx = { cwd: ROOT, env: {}, progress: () => undefined };

  const commandRows: string[][] = [];
  const sections: string[] = [];
  for (const command of COMMANDS) {
    const p = part('cli', command.name);
    const help = (await main([command.name, '--help'], ctx)).text.replace(/\n+$/, '');
    const json = text(p.data.json);
    commandRows.push([
      `[\`${command.name}\`](#${command.name})`,
      `${coded(command.summary)} ${since(p, `rehearse ${command.name}`, p.data.added)}`,
      json && json !== NO_JSON ? `[\`${json}\`](/reference/json/#${json})` : '—',
    ]);
    sections.push(commandSection(command.name, help, p));
  }
  const known = new Set(COMMANDS.map((c) => c.name));
  for (const file of readdirSync(join(PARTS, 'cli')))
    if (!file.startsWith('_') && file.endsWith('.md') && !known.has(file.slice(0, -3)))
      problem(
        `docs/reference/cli/${file}`,
        `describes rehearse ${file.slice(0, -3)}, which Rehearse doesn't have.`,
      );

  const every = /^Every command takes:\n((?: {2}.+\n)+)\n(.+)$/m.exec(USAGE);
  if (!every)
    problem('src/cli.ts', 'USAGE has no “Every command takes:” block to read the global flags from.');
  const globalData = rec(top.data.global);
  const globalRows = (every?.[1] ?? '')
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [, flag, value, says] = /^ {2}--([a-z-]+)(?: (<[^>]+>))?\s+(.+)$/.exec(line) ?? [];
      return [
        `\`--${flag}\``,
        value ? `\`${value}\`` : 'switch',
        `${coded(says ?? '')} ${since(top, `--${flag}`, globalData[flag!])}`,
      ];
    });
  const globals = [...GLOBAL_VALUED, ...GLOBAL_BARE] as string[];
  const shown = globalRows.map((r) => r[0]!.slice(3, -1));
  for (const flag of globals)
    if (!shown.includes(flag)) problem('src/cli.ts', `USAGE doesn't describe the global flag --${flag}.`);
  const versionLine = every?.[2] ?? '';
  globalRows.push([
    '`--version`',
    'switch',
    `${coded(versionLine.replace(/^rehearse --version prints/, 'Given alone, as `rehearse --version`, prints'))} ${since(top, '--version', globalData.version)}`,
  ]);

  const body = placed(top, {
    commands: table(['Command', 'What it does', 'JSON'], commandRows),
    'global flags': table(['Flag', 'Type', 'What it does'], globalRows),
    'each command': sections.join('\n'),
  });
  return page(
    {
      title: text(top.data.title) ?? 'CLI',
      description: text(top.data.description) ?? '',
      type: 'reference',
      editUrl: `${EDIT}/cli`,
    },
    ["import Since from '../../../components/Since.astro';"],
    'src/commands/, src/cli.ts and docs/reference/cli/',
    body,
  );
}

// ---------------------------------------------------------------------------------------------------------------
// The JSON contract page.

interface Schema {
  title?: string;
  description?: string;
  type?: string | string[];
  const?: unknown;
  enum?: unknown[];
  examples?: unknown[];
  format?: string;
  properties?: Record<string, Schema>;
  additionalProperties?: Schema | boolean;
  required?: string[];
  items?: Schema;
  oneOf?: Schema[];
  anyOf?: Schema[];
  allOf?: Schema[];
  $ref?: string;
  $defs?: Record<string, Schema>;
}

const SCHEMA_DIR = join(ROOT, 'schema', 'v1');
const read = (name: string): Schema =>
  JSON.parse(readFileSync(join(SCHEMA_DIR, `${name}.schema.json`), 'utf8')) as Schema;
const COMMON = read('common');

/** What a $ref points at, and where its entry is on the page: a shared def has its own, a schema's def its own. */
function resolve(
  ref: string,
  local: string,
): { name: string; schema: Schema; anchor: string; shared: boolean } {
  const [file, pointer] = ref.split('#');
  if (!pointer) {
    const whole = file!.replace('.schema.json', '');
    return { name: whole, schema: read(whole), shared: true, anchor: whole };
  }
  const name = pointer.split('/').at(-1)!;
  const shared = Boolean(file) || local === 'common';
  const owner = file ? read(file.replace('.schema.json', '')) : read(local);
  const schema = owner.$defs?.[name] ?? {};
  return { name, schema, shared, anchor: (shared ? name : `${local}-${name}`).toLowerCase() };
}

/** The description of what a field points at, when the field has none: a def without fields of its own. */
function describedBy(s: Schema, local: string): string | null {
  const refs = [s, ...(s.oneOf ?? []), ...(s.anyOf ?? [])].filter((x) => x.$ref);
  for (const x of refs) {
    const r = resolve(x.$ref!, local);
    if (!r.schema.properties && r.schema.description) return r.schema.description;
  }
  return null;
}

function typeOf(s: Schema, local: string): string {
  if (s.$ref) {
    const r = resolve(s.$ref, local);
    if (r.schema.properties) return `[${r.name}](#${r.anchor})`;
    if (r.schema.const !== undefined) return `\`${JSON.stringify(r.schema.const)}\``;
    if (r.shared) return `[${r.name}](#${r.anchor})`;
    return typeOf(r.schema, local);
  }
  if (s.const !== undefined) return `\`${JSON.stringify(s.const)}\``;
  if (s.enum) return s.enum.map((v) => `\`${JSON.stringify(v)}\``).join(' or ');
  const alternatives = s.oneOf ?? s.anyOf;
  if (alternatives) return alternatives.map((a) => typeOf(a, local)).join(' or ');
  if (s.allOf) {
    const named = s.allOf.filter((part) => part.$ref).map((part) => typeOf(part, local));
    const more = s.allOf.some((part) => part.properties);
    return `${named.join(' and ')}${more ? ' with more fields' : ''}`;
  }
  const types = Array.isArray(s.type) ? s.type : s.type ? [s.type] : [];
  if (types.length === 0) return 'any';
  return types
    .map((t) => {
      if (t === 'string')
        return s.format === 'date-time' ? 'date-time' : named(s.examples) ? 'open string' : 'string';
      if (t === 'array') return `list of ${s.items ? plural(typeOf(s.items, local)) : 'values'}`;
      if (t === 'object') {
        if (s.properties) {
          const keys = Object.keys(s.properties);
          return keys.length <= 4 ? `\`{${keys.join(', ')}}\`` : 'object';
        }
        if (s.additionalProperties && typeof s.additionalProperties === 'object')
          return `map of string to ${typeOf(s.additionalProperties, local)}`;
        return 'object';
      }
      return t;
    })
    .join(' or ');
}

const plural = (type: string) => (/^[a-z]+$/.test(type) ? (type === 'any' ? 'values' : `${type}s`) : type);

interface Row {
  path: string;
  type: string;
  required: boolean;
  description: string | null;
  examples: unknown[];
}

/** Examples that name values, such as fake or not_found, rather than show a sample, make a string an open one. */
const named = (examples: unknown[] | undefined): boolean =>
  Boolean(examples?.length) && examples!.every((v) => typeof v === 'string' && /^[a-z][a-zA-Z_-]*$/.test(v));

/** The values an open string names as examples, on the field or on the def it points at. */
function examplesOf(s: Schema, local: string): unknown[] {
  if (s.examples) return named(s.examples) ? s.examples : [];
  for (const x of [s, ...(s.oneOf ?? []), ...(s.anyOf ?? [])].filter((y) => y.$ref)) {
    const r = resolve(x.$ref!, local);
    if (!r.shared && named(r.schema.examples)) return r.schema.examples!;
  }
  return [];
}

/** Every field of an object, flat: nested objects as a.b, list items as a[].b, map values as a.<name>.b. */
function rows(s: Schema, local: string, prefix = ''): Row[] {
  const out: Row[] = [];
  for (const [key, field] of Object.entries(s.properties ?? {})) {
    const path = `${prefix}${key}`;
    out.push({
      path,
      type: typeOf(field, local),
      required: (s.required ?? []).includes(key),
      description: field.description ?? describedBy(field, local),
      examples: examplesOf(field, local),
    });
    if (field.properties && Object.keys(field.properties).length > 0)
      out.push(...rows(field, local, `${path}.`));
    if (field.items?.properties) out.push(...rows(field.items, local, `${path}[].`));
    for (const part of field.items?.allOf ?? [])
      if (part.properties) out.push(...rows(part, local, `${path}[].`));
    const values = field.additionalProperties;
    if (values && typeof values === 'object' && values.properties)
      out.push(...rows(values, local, `${path}.<name>.`));
  }
  return out;
}

function fieldTable(all: Row[], notes: Record<string, unknown>, p: Part, label: string): string {
  const used = new Set<string>();
  const body = all.map((r) => {
    const note = text(notes[r.path]);
    const adds = text(rec(notes[r.path]).adds);
    if (note || adds) used.add(r.path);
    if (note && r.description)
      problem(
        where(p),
        `${label} ${r.path}: the schema already describes it, so drop its note, or say what it adds with “adds”.`,
      );
    if (adds && !r.description)
      problem(where(p), `${label} ${r.path}: the schema doesn't describe it, so give a note, not “adds”.`);
    let says = r.description ? coded(r.description) : note;
    if (says && adds) says = `${says} ${adds}`;
    if (!says)
      problem(where(p), `${label} ${r.path} needs a note under fields: the schema doesn't describe it.`);
    const values = r.examples.map(String);
    if (says && values.length > 0 && !values.some((v) => new RegExp(`\\b${v}\\b`).test(says!)))
      says = `${says} Known values: ${values.map((v) => `\`${v}\``).join(', ')}.`;
    return [`\`${r.path}\``, `${r.type}${r.required ? '' : ', optional'}`, says ?? ''];
  });
  for (const key of Object.keys(notes))
    if (!used.has(key)) problem(where(p), `${label}: a note for ${key}, which the schema doesn't have.`);
  return table(['Field', 'Type', 'What it is'], body);
}

function sample(name: string): string | null {
  for (const ext of ['json', 'yaml']) {
    try {
      const raw = readFileSync(join(SCHEMA_DIR, 'samples', `${name}.${ext}`), 'utf8');
      const body = ext === 'json' ? JSON.stringify(JSON.parse(raw), null, 2) : raw;
      return [
        `The sample Rehearse ships, \`schema/v1/samples/${name}.${ext}\`, meets the schema.`,
        '',
        fence(`schema/v1/samples/${name}.${ext}`, ext, body),
      ].join('\n');
    } catch {
      continue;
    }
  }
  return null;
}

/** The commands that print a schema, from its title: "Rehearse v1: rehearse up --json and rehearse down --json". */
const printedBy = (s: Schema) => {
  const said = /^Rehearse v1: (rehearse .+)$/.exec(s.title ?? '')?.[1];
  return said ? coded(said) : null;
};

/** The defs of a schema with fields of their own, each its own entry below the schema's. */
function localDefs(name: string, s: Schema, p: Part): string[] {
  const out: string[] = [];
  const defsData = rec(p.data.defs);
  for (const [def, schema] of Object.entries(s.$defs ?? {})) {
    if (!schema.properties) continue;
    const data = rec(defsData[def]);
    const about = schema.description ?? text(data.about);
    if (!about) problem(where(p), `the def ${def} needs “about” under defs: the schema doesn't describe it.`);
    out.push(
      `### ${name}: ${def}`,
      '',
      about ? coded(about) : '',
      '',
      fieldTable(rows(schema, name), rec(data.fields), p, `${def}`),
      '',
    );
    if (text(data.more)) out.push(text(data.more)!, '');
  }
  for (const def of Object.keys(defsData))
    if (!s.$defs?.[def]?.properties)
      problem(where(p), `describes the def ${def}, which ${name} doesn't have.`);
  return out;
}

function outputSection(name: string, p: Part): string {
  const s = read(name);
  const out: string[] = [`## ${name}`, '', since(p, name, p.data.added), ''];
  if (s.description) out.push(coded(s.description), '');
  const by = printedBy(s);
  out.push(
    `${by ? `Printed by ${by}. ` : ''}Its schema is [\`schema/v1/${name}.schema.json\`](/schema/v1/${name}.schema.json).`,
    '',
  );
  if (s.oneOf) {
    const shapes = rec(p.data.shapes);
    s.oneOf.forEach((shape, i) => {
      const ok = Object.entries(shape.properties ?? {}).find(([, f]) => f.const !== undefined);
      const lead = ok
        ? `When \`${ok[0]}\` is \`${JSON.stringify(ok[1].const)}\`, it has these fields.`
        : `Its shape ${i + 1} has these fields.`;
      out.push(lead, '', fieldTable(rows(shape, name), rec(shapes[String(i + 1)]), p, `shape ${i + 1}`), '');
    });
  } else out.push(fieldTable(rows(s, name), rec(p.data.fields), p, name), '');
  if (p.body) out.push(p.body, '');
  out.push(...localDefs(name, s, p));
  const example = sample(name);
  if (example) out.push(example, '');
  else problem(`schema/v1/samples`, `has no sample for ${name}.`);
  return out.join('\n');
}

function shared(p: Part): string {
  const out: string[] = [];
  const defsData = rec(p.data.defs);
  for (const [def, schema] of Object.entries(COMMON.$defs ?? {})) {
    const data = rec(defsData[def]);
    const about = schema.description ?? text(data.about);
    if (!about) problem(where(p), `the def ${def} needs “about” under defs: the schema doesn't describe it.`);
    out.push(`### ${def}`, '', about ? coded(about) : '', '');
    if (schema.properties) out.push(fieldTable(rows(schema, 'common'), rec(data.fields), p, def), '');
    else out.push(`Type: ${typeOf(schema, 'common')}.`, '');
    if (text(data.more)) out.push(text(data.more)!, '');
  }
  for (const def of Object.keys(defsData))
    if (!COMMON.$defs?.[def])
      problem(where(p), `describes the def ${def}, which common.schema.json doesn't have.`);
  return out.join('\n');
}

function json(): string {
  const top = part('json', '_page');
  const files = readdirSync(SCHEMA_DIR)
    .filter((f) => f.endsWith('.schema.json'))
    .map((f) => f.slice(0, -'.schema.json'.length));
  for (const name of SCHEMAS)
    if (!files.includes(name)) problem('src/schema.ts', `names ${name}, which schema/v1/ lacks.`);
  for (const name of files)
    if (name !== 'common' && !(SCHEMAS as readonly string[]).includes(name))
      problem(`schema/v1/${name}.schema.json`, "isn't one of the schemas src/schema.ts names.");

  const written = new Set(
    readdirSync(join(SCHEMA_DIR, 'samples'))
      .filter((f) => f.endsWith('.yaml'))
      .map((f) => f.slice(0, -'.yaml'.length)),
  );
  const fromCommands = COMMANDS.map((c) => text(part('cli', c.name).data.json)).filter(
    (n): n is string => n !== null && n !== NO_JSON,
  );
  const outputs = [...new Set([...fromCommands, ...SCHEMAS.filter((n) => !written.has(n))])];
  const inputs = SCHEMAS.filter((n) => written.has(n));

  const outputRows: string[][] = [];
  const sections: string[] = [];
  for (const name of outputs) {
    const p = part('json', name);
    const s = read(name);
    const by = text(p.data.printedBy) ?? printedBy(s);
    if (!by) problem(where(p), `“printedBy” must say what prints ${name}: its title names no command.`);
    outputRows.push([`[\`${name}\`](#${name})`, `${by ?? ''} ${since(p, name, p.data.added)}`]);
    sections.push(outputSection(name, p));
  }
  const inputRows = inputs.map((name) => {
    const p = part('json', name);
    const s = read(name);
    const page = text(p.data.page);
    if (!page) problem(where(p), '“page” must name the page that documents this file.');
    return [
      `[\`${name}\`](/schema/v1/${name}.schema.json)`,
      `${coded(s.description?.split(/(?<=\.)\s/)[0] ?? '')} See [${text(p.data.label) ?? name}](${page ?? '/'}). ${since(p, name, p.data.added)}`,
    ];
  });
  for (const file of readdirSync(join(PARTS, 'json')))
    if (
      !file.startsWith('_') &&
      file !== 'common.md' &&
      file.endsWith('.md') &&
      !files.includes(file.slice(0, -3))
    )
      problem(
        `docs/reference/json/${file}`,
        `describes ${file.slice(0, -3)}, which schema/v1/ doesn't have.`,
      );

  const body = placed(top, {
    outputs: table(['Schema', 'Printed by'], outputRows),
    inputs: table(['Schema', 'Describes'], inputRows),
    shared: shared(part('json', 'common')),
    'each output': sections.join('\n'),
  });
  return page(
    {
      title: text(top.data.title) ?? 'JSON contract',
      description: text(top.data.description) ?? '',
      type: 'reference',
      editUrl: `${EDIT}/json`,
    },
    ["import Since from '../../../components/Since.astro';"],
    'schema/v1/ and docs/reference/json/',
    body,
  );
}

const cliPage = await cli();
const jsonPage = json();
if (problems.length > 0) {
  process.stderr.write(
    `The reference pages can't be generated: the hand-written parts and the code disagree.\n${problems.map((p) => `  ${p}`).join('\n')}\n`,
  );
  process.exit(1);
}
write('reference/cli.mdx', cliPage);
write('reference/json.mdx', jsonPage);
process.stdout.write('Generated reference/cli.mdx and reference/json.mdx.\n');
