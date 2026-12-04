import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { stateDir } from '../services/index.ts';
import type { Command } from './grammar.ts';

export interface WalkBegan {
  driver: 'service' | 'browser';
  service: string | null;
  piece: string | null;
  world: string | null;
  person: string | null;
  start: string | null;
  since: string;
}

export interface Walked {
  command: Command;
  ok: boolean;
  secret?: true;
}

export interface Walk {
  began: WalkBegan;
  steps: Walked[];
}

const ONLY_THIS_USER_READS_IT = 0o600;

export const walkFileOf = (manifestDir: string): string =>
  path.join(stateDir(manifestDir), 'drive-steps.jsonl');

export function beginWalk(manifestDir: string, began: WalkBegan): void {
  mkdirSync(stateDir(manifestDir), { recursive: true });
  writeFileSync(walkFileOf(manifestDir), `${JSON.stringify({ began })}\n`, { mode: ONLY_THIS_USER_READS_IT });
}

export function walked(command: Command, ok: boolean, secret: boolean): Walked {
  if (!secret) return { command, ok };
  const hidden =
    command.command === 'fill' || command.command === 'type' ? { ...command, text: '' } : command;
  return { command: hidden, ok, secret: true };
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
