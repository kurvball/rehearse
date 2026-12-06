import { STARTER_BLOCKS } from '../manifest/index.ts';
import { escapeGlob } from '../scenarios/index.ts';
import { counted, hasControl, printable } from './finding.ts';
import type { DetectedKey } from './keys.ts';
import { joined } from './repository.ts';
import type { Blocks } from './scenarios.ts';
import type { Service } from './services.ts';

export interface Plan {
  base: { branch: string; from: string } | null;
  prepare: { command: string; from: string[] } | null;
  services: readonly Service[];
  keys: readonly DetectedKey[];
  blocks: Blocks;
  prefix: string;
}

const HEAD = `# rehearse.yaml: what this repository has, so a change can be rehearsed before it ships.
# rehearse init --detect wrote the blocks it found, each saying what from, and left the rest commented.
# Every block is optional. Reference: the docs' rehearse.yaml page.
version: 1
`;

const WHAT: Readonly<Record<Service['server'], string>> = {
  vite: "Vite's dev server",
  next: "Next's dev server",
  astro: "Astro's dev server",
  node: 'a Node server that reads PORT',
};

const SPECIAL = /^(?:true|false|yes|no|on|off|y|n|null|~)$/i;
const NUMBER =
  /^[-+]?(?:\d[\d_]*(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$|^0x[\da-f]+$|^0o[0-7]+$|^[-+]?\.(?:inf|nan)$/i;

const doubleQuoted = (value: string): string =>
  JSON.stringify(value).replace(/[\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16)}`);

const singleQuoted = (value: string): string =>
  hasControl(value) ? doubleQuoted(value) : `'${value.replace(/'/g, "''")}'`;

export function scalar(value: string): string {
  if (hasControl(value)) return doubleQuoted(value);
  const plain =
    /^[A-Za-z0-9_./(]/.test(value) &&
    !/[\n\t]|: | #|:$|\s$/.test(value) &&
    !SPECIAL.test(value) &&
    !NUMBER.test(value);
  return plain ? value : `'${value.replace(/'/g, "''")}'`;
}

const list = (values: readonly string[]): string => `[${values.map(singleQuoted).join(', ')}]`;

const and = (items: readonly string[]): string =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

const explanation = (block: string): string => block.split('\n')[0]!;

function commentedLine(line: string): string {
  if (line === '') return line;
  const indented = /^(\s+)#\s?(.*)$/.exec(line);
  if (indented) return `# ${indented[1]}${indented[2]}`;
  return line.startsWith('#') ? line : `# ${line}`;
}

export const commented = (block: string): string => block.split('\n').map(commentedLine).join('\n');

function base(plan: Plan): string {
  if (!plan.base) return STARTER_BLOCKS.base;
  return `${explanation(STARTER_BLOCKS.base)}\n# Detected from ${printable(plan.base.from)}.\nbase: ${scalar(plan.base.branch)}\n`;
}

function prepare(plan: Plan): string {
  if (!plan.prepare) return STARTER_BLOCKS.prepare;
  return `${explanation(STARTER_BLOCKS.prepare)}\n# Detected from ${printable(and(plan.prepare.from))}.\nprepare: ${scalar(plan.prepare.command)}\n`;
}

function services(plan: Plan): string {
  if (plan.services.length === 0) return commented(STARTER_BLOCKS.services);
  const lines = [explanation(STARTER_BLOCKS.services), 'services:'];
  for (const s of plan.services) {
    const cwd = joined(plan.prefix, s.pkg.dir);
    const env = Object.entries(s.env);
    lines.push(
      `  # Detected from ${printable(s.pkg.file)}: ${WHAT[s.server]}${s.built ? ', built first' : ''}.`,
      `  ${s.name}:`,
      `    up: ${scalar(s.up)}`,
      ...(cwd ? [`    cwd: ${scalar(cwd)}`] : []),
      '    port: auto',
      `    ready: ${scalar(s.ready)}`,
      ...(env.length ? ['    env:', ...env.map(([k, v]) => `      ${k}: ${scalar(v)}`)] : []),
      ...keysGivenTo(plan, s),
    );
  }
  return `${lines.join('\n')}\n`;
}

function keysGivenTo(plan: Plan, s: Service): string[] {
  const given = plan.keys.filter((k) => k.services.includes(s.name));
  return given.length ? ['    keys:', ...given.map((k) => `      ${k.env}: ${scalar(k.name)}`)] : [];
}

function keys(plan: Plan): string | null {
  if (plan.keys.length === 0) return null;
  return [
    '# The keys services get as they start, by name: where each comes from, never its value.',
    '# None says where it is yet: keep each with rehearse keys add <key>, or give it from: op://vault/item/field.',
    'keys:',
    ...plan.keys.flatMap((k) => [
      `  # ${k.onlyNamed ? 'Named' : 'Read'} in ${printable(k.from)}.`,
      `  ${scalar(k.name)}:`,
    ]),
    '',
  ].join('\n');
}

function scenarios(plan: Plan): string {
  const b = plan.blocks;
  if (!b.pieces && !b.flows && !b.calls && !b.files) return commented(STARTER_BLOCKS.scenarios);
  const starter = new Map(
    STARTER_BLOCKS.scenarios
      .split('\n')
      .map((line) => /^ {2}(\w+):/.exec(line))
      .filter((m): m is RegExpExecArray => m !== null)
      .map((m) => [m[1]!, m.input.trim()]),
  );
  const block = (
    kind: string,
    from: string,
    paths: readonly string[],
    settings: [string, string | null][],
  ) => {
    const set = settings.filter((s): s is [string, string] => s[1] !== null);
    const globs = list(paths.map((p) => joined(escapeGlob(plan.prefix), p)));
    return [
      `  # Detected from ${printable(from)}.`,
      ...(set.length
        ? [`  ${kind}:`, `    paths: ${globs}`, ...set.map(([k, v]) => `    ${k}: ${scalar(v)}`)]
        : [`  ${kind}: ${globs}`]),
    ];
  };
  const left = (kind: string) => [`  # ${starter.get(kind)}`];
  const lines = [
    explanation(STARTER_BLOCKS.scenarios),
    'scenarios:',
    ...(b.pieces
      ? block(
          'pieces',
          `${counted(b.pieces.count, 'story file', 'story files')}${b.pieces.previewFile ? ` and ${b.pieces.previewFile}` : ''}`,
          b.pieces.paths,
          [['preview', b.pieces.preview]],
        )
      : left('pieces')),
    ...(b.flows
      ? block('flows', counted(b.flows.count, 'flow file', 'flow files'), b.flows.paths, [
          ['service', b.flows.service],
        ])
      : left('flows')),
    ...(b.calls
      ? block('calls', counted(b.calls.count, '.hurl file', '.hurl files'), b.calls.paths, [
          ['service', b.calls.service],
        ])
      : left('calls')),
    ...(b.files
      ? block('files', counted(b.files.count, 'file scenario', 'file scenarios'), b.files.paths, [])
      : left('files')),
  ];
  return `${lines.join('\n')}\n`;
}

export function manifestText(plan: Plan): string {
  return [
    HEAD,
    base(plan),
    prepare(plan),
    services(plan),
    ...[keys(plan)].filter((block): block is string => block !== null),
    commented(STARTER_BLOCKS.people),
    commented(STARTER_BLOCKS.worlds),
    commented(STARTER_BLOCKS.standins),
    scenarios(plan),
  ].join('\n');
}
