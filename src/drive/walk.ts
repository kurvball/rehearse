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
}

export type Hidden = 'password' | 'unseen' | 'token';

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

export const walkFileOf = (manifestDir: string): string =>
  path.join(stateDir(manifestDir), 'drive-steps.jsonl');

export function beginWalk(manifestDir: string, began: WalkBegan): void {
  mkdirSync(stateDir(manifestDir), { recursive: true });
  writeFileSync(walkFileOf(manifestDir), `${JSON.stringify({ began })}\n`, { mode: ONLY_THIS_USER_READS_IT });
}

export function keptText(
  text: string,
  tokens: Readonly<Record<string, string>>,
  person: string | null,
  fillsIn: boolean,
): Kept | null {
  const held = Object.entries(tokens).filter(([, t]) => t.length >= SHORTEST_TOKEN && text.includes(t));
  if (held.length === 0) return { text, fillsIn: false };
  if (!fillsIn || !person || held.some(([name]) => name !== person) || placeholdersIn(text).length > 0)
    return null;
  return { text: text.split(tokens[person]!).join('{{token}}'), fillsIn: true };
}

export function walked(
  command: Command,
  ok: boolean,
  typed: Typed,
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
