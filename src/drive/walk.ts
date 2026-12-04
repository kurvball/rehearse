import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { placeholdersIn } from '../manifest/index.ts';
import { stateDir } from '../services/index.ts';
import type { Command } from './grammar.ts';
import type { Typed } from './watcher.ts';

export interface WalkBegan {
  driver: 'service' | 'browser';
  service: string | null;
  piece: string | null;
  world: string | null;
  person: string | null;
  start: string | null;
  since: string;
  trimmed?: true;
}

export type Hidden = 'password' | 'unseen' | 'token' | 'pending';

export interface Walked {
  command: Command;
  ok: boolean;
  hid?: Hidden;
  fillsIn?: true;
}

export interface Walk {
  began: WalkBegan;
  steps: Walked[];
}

export interface Kept {
  text: string;
  fillsIn: boolean;
}

const ONLY_THIS_USER_READS_IT = 0o600;

const SHORTEST_TOKEN = 6;

const SHORTEST_PART = 12;

const SHORTEST_BASE64 = 8;

export const walkFileOf = (manifestDir: string): string =>
  path.join(stateDir(manifestDir), 'drive-steps.jsonl');

export function beginWalk(manifestDir: string, began: WalkBegan): void {
  mkdirSync(stateDir(manifestDir), { recursive: true });
  writeFileSync(walkFileOf(manifestDir), `${JSON.stringify({ began })}\n`, { mode: ONLY_THIS_USER_READS_IT });
}

function base64Within(token: string): string[] {
  const bytes = Buffer.from(token, 'utf8');
  const unsettledAtFirst = [0, 2, 3];
  return [0, 1, 2].flatMap((before) => {
    const all = Buffer.concat([Buffer.alloc(before), bytes]).toString('base64');
    const settled = all.slice(unsettledAtFirst[before], Math.floor(((before + bytes.length) * 8) / 6));
    return settled.length >= SHORTEST_BASE64
      ? [settled, settled.replace(/\+/g, '-').replace(/\//g, '_')]
      : [];
  });
}

function holds(text: string, token: string): boolean {
  const lower = text.toLowerCase();
  const wanted = token.toLowerCase();
  if (lower.includes(wanted) || lower.includes(encodeURIComponent(token).toLowerCase())) return true;
  if (base64Within(token).some((b) => text.includes(b))) return true;
  for (let at = 0; at + SHORTEST_PART <= wanted.length; at += 1)
    if (lower.includes(wanted.slice(at, at + SHORTEST_PART))) return true;
  return false;
}

export const holdsAToken = (text: string, tokens: Readonly<Record<string, string>>): boolean =>
  Object.values(tokens).some((t) => t.length >= SHORTEST_TOKEN && holds(text, t));

export function keptText(
  text: string,
  tokens: Readonly<Record<string, string>>,
  person: string | null,
  fillsIn: boolean,
): Kept | null {
  const own = person ? tokens[person] : undefined;
  const ownHere = own !== undefined && own.length >= SHORTEST_TOKEN && text.includes(own);
  const rest = ownHere ? text.split(own).join('\0') : text;
  if (holdsAToken(rest, tokens)) return null;
  if (!ownHere) return { text, fillsIn: false };
  if (!fillsIn || placeholdersIn(text).length > 0) return null;
  return { text: text.split(own).join('{{token}}'), fillsIn: true };
}

export function startWithoutTokens(
  start: string,
  tokens: Readonly<Record<string, string>>,
): { start: string; trimmed: boolean } {
  if (!holdsAToken(start, tokens)) return { start, trimmed: false };
  const where = start.replace(/[?#].*$/, '') || '/';
  return { start: holdsAToken(where, tokens) ? '/' : where, trimmed: true };
}

export function walked(
  command: Command,
  ok: boolean,
  typed: Typed | 'pending',
  tokens: Readonly<Record<string, string>> = {},
  person: string | null = null,
): Walked {
  if (command.command !== 'fill' && command.command !== 'type') return { command, ok };
  const without = { ...command, text: '' };
  if (!ok) return { command: without, ok };
  if (typed !== 'shown') return { command: without, ok, hid: typed };
  const kept = keptText(command.text, tokens, person, command.command === 'fill');
  if (!kept) return { command: without, ok, hid: 'token' };
  return { command: { ...command, text: kept.text }, ok, ...(kept.fillsIn && { fillsIn: true as const }) };
}

export function addToWalk(manifestDir: string, step: Walked): void {
  const file = walkFileOf(manifestDir);
  if (existsSync(file)) appendFileSync(file, `${JSON.stringify(step)}\n`);
}

export function rewriteWalk(manifestDir: string, index: number, step: Walked): void {
  let lines: string[];
  try {
    lines = readFileSync(walkFileOf(manifestDir), 'utf8').split('\n');
  } catch {
    return;
  }
  if (!lines[index + 1]) return;
  lines[index + 1] = JSON.stringify(step);
  writeFileSync(walkFileOf(manifestDir), lines.join('\n'));
}

const readLine = (line: string): unknown => {
  try {
    return JSON.parse(line) as unknown;
  } catch {
    return null;
  }
};

const isWalked = (v: unknown): v is Walked =>
  Boolean(v) &&
  typeof v === 'object' &&
  typeof (v as Walked).ok === 'boolean' &&
  typeof (v as Walked).command?.command === 'string';

export function readWalk(manifestDir: string): Walk | null {
  let text: string;
  try {
    text = readFileSync(walkFileOf(manifestDir), 'utf8');
  } catch {
    return null;
  }
  const [first, ...rest] = text.split('\n').filter(Boolean).map(readLine);
  const began = (first as { began?: WalkBegan } | null)?.began;
  if (!began || typeof began !== 'object') return null;
  return { began, steps: rest.filter(isWalked) };
}
