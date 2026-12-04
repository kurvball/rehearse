import { createHash } from 'node:crypto';
import type { ScenarioRef } from '../scenarios/index.ts';
import type { Compared, Comparison } from './compare.ts';
import type { Difference } from './diff.ts';

export interface GateLink {
  title: string;
  url: string;
  kind?: string;
}

export interface GateAnnotation {
  file: string;
  line?: number;
  level: 'error' | 'warning' | 'notice';
  title: string;
  message: string;
  id: string;
}

export interface GateAnswer {
  v: 1;
  ok: boolean;
  summary: string;
  details: string;
  annotations: GateAnnotation[];
  links: GateLink[];
  tool: { name: string; version: string };
}

export interface GateOptions {
  fileOf(s: ScenarioRef): string | null;
  links: readonly GateLink[];
  version: string;
}

const SUMMARY_LIMIT = 200;
const DETAILS_LIMIT = 10_000;
const KEPT_FOR_THE_ANNOUNCE_BLOCK = 2_000;
const VALUE_LIMIT = 80;
const DIFFERENCES_SHOWN = 3;
const ANNOUNCE_GUIDE = 'https://rehearse.kurvball.ca/guides/announce/';

const ID_LIMIT = 200;
const MESSAGE_LIMIT = 2_000;
const WORD_JOINER = '\u2060';

const oneLine = (text: string) => text.replace(/\s*[\r\n]+\s*/g, ' ').trim();

function clipped(text: string, limit: number): string {
  const points = Array.from(text);
  return points.length <= limit
    ? text
    : `${points
        .slice(0, limit - 1)
        .join('')
        .trimEnd()}…`;
}

const noMention = (text: string) => text.replace(/@(?=[A-Za-z0-9])/g, `@${WORD_JOINER}`);

const escapedMarkdown = (text: string) => noMention(text.replace(/[\\`*_[\]<>#|~]/g, (c) => `\\${c}`));

const plain = (text: string) => escapedMarkdown(oneLine(text));

function withCodeSpansKept(text: string): string {
  const line = oneLine(text);
  const runs = [...line.matchAll(/`+/g)].map((m) => ({ at: m.index, length: m[0].length }));
  let out = '';
  let from = 0;
  for (let k = 0; k < runs.length; k += 1) {
    const open = runs[k]!;
    const j = runs.findIndex((r, i) => i > k && r.length === open.length);
    if (j === -1) continue;
    const end = runs[j]!.at + open.length;
    out += `${escapedMarkdown(line.slice(from, open.at))}${line.slice(open.at, end)}`;
    from = end;
    k = j;
  }
  return out + escapedMarkdown(line.slice(from));
}

function idOf(prefix: string, scenario: string): string {
  const id = `${prefix}${scenario}`;
  return id.length <= ID_LIMIT ? id : `${prefix}${createHash('sha256').update(scenario).digest('hex')}`;
}

const told = (text: string) => clipped(oneLine(text), MESSAGE_LIMIT);

function code(text: string): string {
  const shown = clipped(oneLine(text), VALUE_LIMIT);
  const ticks = '`'.repeat(Math.max(0, ...[...shown.matchAll(/`+/g)].map((m) => m[0].length)) + 1);
  return ticks.length === 1 ? `\`${shown}\`` : `${ticks} ${shown} ${ticks}`;
}

const whereOf = (s: ScenarioRef) => `${s.file}${s.line ? `:${s.line}` : ''}`;

const differenceLine = (d: Difference) =>
  `${code(d.path)}: ${code(d.base)} → ${code(d.head)}${d.count > 1 ? ` (${d.count} places)` : ''}`;

const whatChanged = (d: Difference) => oneLine(`${d.path}: ${d.base} → ${d.head}`);

const failsOnlyHere = (s: Compared) => s.verdict === 'fails' && !s.failsOnBase;

function itemOf(s: Compared): string[] {
  const head = `- **${plain(s.scenario.name)}** · ${code(whereOf(s.scenario))}`;
  if (s.verdict === 'fails') {
    const f = s.failures[0];
    const why = f
      ? ` — ${plain(f.text)}${f.expected !== null || f.got !== null ? `: expected ${code(f.expected ?? '—')}, got ${code(f.got ?? '—')}` : ''}`
      : '';
    return [`${head}${why}${s.failsOnBase ? ' (it fails on the base too)' : ''}`];
  }
  if (s.verdict === 'said') {
    const said =
      s.said === 'announced' && s.why
        ? ` — announced: ${withCodeSpansKept(s.why)}`
        : ' — its definition was edited';
    return [`${head}${said}`];
  }
  const shown = s.differences.slice(0, DIFFERENCES_SHOWN).map((d) => `  - ${differenceLine(d)}`);
  const more = s.differences.length - DIFFERENCES_SHOWN;
  return [head, ...shown, ...(more > 0 ? [`  - … ${more} more`] : [])];
}

interface Section {
  heading: string;
  items: string[][];
}

function sectionsOf(c: Comparison): Section[] {
  const of = (pick: (s: Compared) => boolean) => c.scenarios.filter(pick).map(itemOf);
  return [
    { heading: 'Fails on the head', items: of(failsOnlyHere) },
    { heading: 'Changed without saying so', items: of((s) => s.verdict === 'unsaid') },
    {
      heading: 'Not run',
      items: c.notRun.map((n) => [
        `- **${plain(n.scenario.name)}** · ${code(whereOf(n.scenario))} — on the ${n.side}, at ${plain(n.step)}: ${plain(n.says)}`,
      ]),
    },
    { heading: 'Fails on the base too', items: of((s) => s.verdict === 'fails' && s.failsOnBase) },
    { heading: 'Changed and said so', items: of((s) => s.verdict === 'said') },
    { heading: 'New', items: of((s) => s.verdict === 'new') },
    {
      heading: 'Gone from the head',
      items: c.gone.map((g) => [`- **${plain(g.name)}** · ${code(whereOf(g))}`]),
    },
  ].filter((s) => s.items.length > 0);
}

function announceBlock(unsaid: readonly Compared[], room: number): string[] {
  if (unsaid.length === 0) return [];
  const intro = [
    '### Announce what you meant',
    '',
    'If a change above was meant, add its line to the changeset this pull request adds, and rewrite its why. See',
    `[announcing a change](${ANNOUNCE_GUIDE}).`,
    '',
  ];
  const lines: string[] = [];
  let used = intro.join('\n').length + 40;
  for (const s of unsaid) {
    const line = `rehearse: ${s.scenario.id} — ${clipped(whatChanged(s.differences[0]!), 160)}`;
    if (used + line.length + 1 > room) break;
    lines.push(line);
    used += line.length + 1;
  }
  const left = unsaid.length - lines.length;
  return [
    ...intro,
    '```announce',
    ...lines,
    '```',
    ...(left > 0
      ? ['', `… and ${left} more: \`rehearse announce --draft --format changeset\` prints them all.`]
      : []),
  ];
}

function detailsOf(c: Comparison): string {
  const out = [`**${plain(c.line)}**`];
  if (!c.base.ok || !c.head.ok) {
    const side = c.base.ok ? c.head : c.base;
    out.push(
      '',
      `The ${c.base.ok ? 'head' : 'base'} didn't come up, at ${plain(side.step ?? 'start')}: ${plain(side.says ?? '')}`,
    );
    return clipped(out.join('\n'), DETAILS_LIMIT);
  }
  const unsaid = c.scenarios.filter((s) => s.verdict === 'unsaid');
  const room = DETAILS_LIMIT - (unsaid.length ? KEPT_FOR_THE_ANNOUNCE_BLOCK : 0) - 200;
  let length = out[0]!.length;
  let left = 0;
  for (const section of sectionsOf(c)) {
    const heading = ['', `### ${section.heading}`, ''];
    let started = false;
    for (const item of section.items) {
      const text = [...(started ? [] : heading), ...item].join('\n');
      if (length + text.length + 1 > room) {
        left += 1;
        continue;
      }
      out.push(...(started ? [] : heading), ...item);
      length += text.length + 1;
      started = true;
    }
  }
  if (left > 0) out.push('', `… and ${left} more: the full comparison is in the run.`);
  const block = announceBlock(unsaid, KEPT_FOR_THE_ANNOUNCE_BLOCK);
  if (block.length) out.push('', ...block);
  return out.join('\n');
}

function annotationOf(s: Compared, fileOf: GateOptions['fileOf']): GateAnnotation | null {
  const file = fileOf(s.scenario);
  if (!file) return null;
  const at = { file, ...(s.scenario.line && { line: s.scenario.line }) };
  const id = idOf(`rehearse:${s.verdict}:`, s.scenario.id);
  const name = oneLine(s.scenario.name);
  if (failsOnlyHere(s)) {
    const f = s.failures[0];
    return {
      ...at,
      level: 'error',
      title: 'Fails on the head',
      message: told(`${name} fails on the head and not on the base${f ? `: ${f.text}` : ''}.`),
      id,
    };
  }
  if (s.verdict === 'unsaid')
    return {
      ...at,
      level: 'error',
      title: 'Changed without saying so',
      message: told(
        `${name} changed: ${clipped(whatChanged(s.differences[0]!), 300)}${s.differences.length > 1 ? `, and ${s.differences.length - 1} more` : ''}. If it was meant, announce it in the changeset (rehearse: ${s.scenario.id}); if not, fix it.`,
      ),
      id,
    };
  if (s.verdict === 'fails')
    return {
      ...at,
      level: 'warning',
      title: 'Fails on the base too',
      message: told(`${name} fails on both sides: not this change's doing.`),
      id,
    };
  if (s.verdict === 'said')
    return {
      ...at,
      level: 'notice',
      title: 'Changed and said so',
      message: told(
        `${name} changed, as ${s.said === 'announced' && s.why ? `announced: ${s.why}` : 'its definition was edited'}.`,
      ),
      id,
    };
  if (s.verdict === 'new')
    return { ...at, level: 'notice', title: 'New', message: told(`${name} is new on the head.`), id };
  return null;
}

const MOST_IMPORTANT_FIRST = [
  'Fails on the head',
  'Changed without saying so',
  'Not run',
  'Fails on the base too',
  'Changed and said so',
  'New',
];

const rankOf = (a: GateAnnotation) => MOST_IMPORTANT_FIRST.indexOf(a.title);

function annotationsOf(c: Comparison, fileOf: GateOptions['fileOf']): GateAnnotation[] {
  const notRun = c.notRun.flatMap((n): GateAnnotation[] => {
    const file = fileOf(n.scenario);
    if (!file) return [];
    return [
      {
        file,
        ...(n.scenario.line && { line: n.scenario.line }),
        level: 'error',
        title: 'Not run',
        message: told(`${n.scenario.name} didn't run on the ${n.side}, at ${n.step}: ${n.says}`),
        id: idOf(`rehearse:not-run:${n.side}:`, n.scenario.id),
      },
    ];
  });
  return [...c.scenarios.flatMap((s) => annotationOf(s, fileOf) ?? []), ...notRun]
    .sort((a, b) => rankOf(a) - rankOf(b))
    .slice(0, 1000);
}

export function gateAnswer(c: Comparison, o: GateOptions): GateAnswer {
  const unsaid = c.scenarios.some((s) => s.verdict === 'unsaid');
  return {
    v: 1,
    ok: c.ok,
    summary: clipped(noMention(oneLine(c.line)), SUMMARY_LIMIT),
    details: detailsOf(c),
    annotations: annotationsOf(c, o.fileOf),
    links: [
      ...o.links,
      ...(unsaid ? [{ title: 'Announce a change', url: ANNOUNCE_GUIDE, kind: 'docs' }] : []),
    ].slice(0, 20),
    tool: { name: 'rehearse', version: o.version },
  };
}
