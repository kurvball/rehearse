import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { RehearseError } from '../errors.ts';
import { infoOf, topOf } from '../git/index.ts';
import type { Manifest } from '../manifest/index.ts';
import { scrub, tokensInTheEnvironment } from '../people/index.ts';
import { readScenarios } from '../scenarios/index.ts';
import { validate } from '../schema.ts';
import { stateDir } from '../services/index.ts';
import { baseAsked, lastCompared, type LastCompared } from './compared.ts';
import { personIn, worldIn } from './http.ts';

export const SPEAKER_KINDS = ['person', 'agent', 'teammate', 'system'] as const;

export interface Speaker {
  kind: (typeof SPEAKER_KINDS)[number];
  name: string;
  onBehalfOf?: string;
}

const NAMED_AT_MOST = 200;

export const nameIn = (v: unknown): string | null => {
  const name =
    typeof v === 'string'
      ? v
          .replace(/\s+/g, ' ')
          .replace(/[\p{Cc}\p{Cf}]/gu, '')
          .trim()
      : '';
  return name && [...name].length <= NAMED_AT_MOST ? name : null;
};

export function speakerIn(v: unknown): Speaker | undefined {
  if (v === undefined || v === null) return undefined;
  const given = typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const kind = SPEAKER_KINDS.find((k) => k === given.kind);
  const name = nameIn(given.name);
  const onBehalfOf = given.onBehalfOf === undefined ? undefined : nameIn(given.onBehalfOf);
  if (!kind || !name || onBehalfOf === null)
    throw new RehearseError(
      'usage',
      `Say who answered as speaker: { kind, name, onBehalfOf? }, the kind ${SPEAKER_KINDS.join(', ')}, each name up to ${NAMED_AT_MOST} characters.`,
    );
  return { kind, name, ...(onBehalfOf !== undefined && { onBehalfOf }) };
}

export interface TryLine {
  v: 1;
  scenario: string;
  works: boolean;
  note: string;
  speaker?: Speaker;
  world: string | null;
  person: string | null;
  mode: string;
  verdict: string | null;
  base: string | null;
  head: string | null;
  at: string;
}

export interface TryGiven {
  id: string;
  works: boolean;
  note: string;
  speaker: Speaker | undefined;
  world: string | null;
  person: string | null;
  mode: string;
}

export interface TryPlace {
  m: Manifest;
  head: { path: string; ref: string | null };
  compared: LastCompared;
  triesFile: string;
  tokens(): Record<string, string>;
}

const NOTED_AT_MOST = 4000;

export const triesFileOf = (m: Manifest): string => path.join(stateDir(m.dir), 'tries.jsonl');

export const triesIn = (triesFile: string, id: string): TryLine[] => {
  if (!existsSync(triesFile)) return [];
  return readFileSync(triesFile, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as TryLine)
    .filter((t) => t.scenario === id)
    .toReversed();
};

export function keepTry(p: TryPlace, t: TryGiven): TryLine {
  const tokens = p.tokens();
  const speaker = t.speaker && {
    ...t.speaker,
    name: scrub(t.speaker.name, tokens),
    ...(t.speaker.onBehalfOf !== undefined && { onBehalfOf: scrub(t.speaker.onBehalfOf, tokens) }),
  };
  const head = infoOf(p.m, p.head.path, p.head.ref).commit;
  const from = p.compared.newerOf(t.id);
  const c = from?.comparison ?? p.compared.latest();
  const ofThisCommit = c !== null && c.head.checkout.commit === head;
  const line: TryLine = {
    v: 1,
    scenario: t.id,
    works: t.works,
    note: scrub(t.note.slice(0, NOTED_AT_MOST), tokens),
    ...(speaker && { speaker }),
    world: t.world,
    person: t.person,
    mode: t.mode,
    verdict: ofThisCommit ? (from?.entry.verdict ?? null) : null,
    base: ofThisCommit ? c.base.checkout.commit : null,
    head,
    at: new Date().toISOString(),
  };
  const invalid = validate('try', line);
  if (invalid.length) throw new RehearseError('usage', invalid[0]!.says);
  mkdirSync(path.dirname(p.triesFile), { recursive: true });
  appendFileSync(p.triesFile, `${JSON.stringify(line)}\n`);
  return line;
}

export interface AnswerOptions {
  manifest: Manifest;
  scenario: string;
  works: boolean;
  speaker: Speaker;
  note?: string;
  mode?: string;
  world?: string | null;
  as?: string | null;
  base?: string | null;
  checkout?: string | null;
  cwd?: string;
}

export const ANSWER_MODES = ['base', 'head', 'diff'];

export async function recordAnswer(o: AnswerOptions): Promise<TryLine> {
  const m = o.manifest;
  const cwd = o.cwd ?? process.cwd();
  const head = o.checkout ? path.resolve(cwd, o.checkout) : (m.checkout ?? topOf(m.dir) ?? m.dir);
  const speaker = speakerIn(o.speaker);
  if (!speaker) throw new RehearseError('usage', 'Say who answered: give a speaker.');
  const mode = o.mode ?? 'head';
  if (!ANSWER_MODES.includes(mode))
    throw new RehearseError('usage', `The mode is ${ANSWER_MODES.join(', ')}, not “${mode}”.`);
  const place: TryPlace = {
    m,
    head: { path: head, ref: null },
    compared: lastCompared(
      path.join(stateDir(m.dir), 'compare'),
      head,
      baseAsked(head, o.base ?? m.base, cwd),
    ),
    triesFile: triesFileOf(m),
    tokens: () => tokensInTheEnvironment(m),
  };
  if (
    !place.compared.newerEntryOf(o.scenario) &&
    !(await readScenarios(m, head)).scenarios.some((s) => s.id === o.scenario)
  )
    throw new RehearseError(
      'no_scenario',
      `There is no scenario “${o.scenario}”: \`rehearse list\` names the scenarios.`,
    );
  return keepTry(place, {
    id: o.scenario,
    works: o.works,
    note: o.note ?? '',
    speaker,
    world: worldIn(m, o.world),
    person: personIn(m, o.as),
    mode,
  });
}
