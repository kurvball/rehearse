import { randomBytes } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Manifest } from '../manifest/index.ts';
import { alive, stateDir } from '../services/index.ts';

export const STARTS_WITHIN_MS = 600_000;
const ABANDONED_AFTER_MS = STARTS_WITHIN_MS + 60_000;
const BEING_WRITTEN_FOR_MS = 5_000;
const ONLY_THIS_USER_READS = 0o600;

export interface Starting {
  by: number;
  stage: number | null;
  since: number;
}

const claimOf = (m: Manifest): string => path.join(stateDir(m.dir), 'stage-starting.json');
const stopMarkOf = (m: Manifest): string => path.join(stateDir(m.dir), 'stage-stopped.json');
const besideIt = (file: string): string => `${file}.${process.pid}.${randomBytes(4).toString('hex')}`;

function read(file: string): Starting | 'unreadable' | null {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  try {
    return JSON.parse(text) as Starting;
  } catch {
    return 'unreadable';
  }
}

function writtenAgo(file: string): number {
  try {
    return Date.now() - statSync(file).mtimeMs;
  } catch {
    return Infinity;
  }
}

function abandoned(file: string, claim: Starting | 'unreadable'): boolean {
  if (claim === 'unreadable') return writtenAgo(file) > BEING_WRITTEN_FOR_MS;
  return !(claim.by > 0 && alive(claim.by)) || Date.now() - claim.since > ABANDONED_AFTER_MS;
}

function putBack(aside: string, file: string): void {
  try {
    linkSync(aside, file);
  } catch {
    return;
  }
}

function setAsideIfAbandoned(file: string): void {
  const aside = besideIt(file);
  try {
    renameSync(file, aside);
  } catch {
    return;
  }
  const claim = read(aside);
  if (claim !== null && !abandoned(aside, claim)) putBack(aside, file);
  rmSync(aside, { force: true });
}

function replace(file: string, text: string): void {
  const temp = besideIt(file);
  writeFileSync(temp, text, { mode: ONLY_THIS_USER_READS });
  renameSync(temp, file);
}

export function claimStarting(m: Manifest): boolean {
  mkdirSync(stateDir(m.dir), { recursive: true });
  const file = claimOf(m);
  const mine: Starting = { by: process.pid, stage: null, since: Date.now() };
  for (let tries = 0; tries < 2; tries++) {
    try {
      writeFileSync(file, JSON.stringify(mine), { flag: 'wx', mode: ONLY_THIS_USER_READS });
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const other = read(file);
      if (other !== null && !abandoned(file, other)) return false;
      setAsideIfAbandoned(file);
    }
  }
  return false;
}

function heldHere(m: Manifest): Starting | null {
  const claim = read(claimOf(m));
  return claim !== null && claim !== 'unreadable' && claim.by === process.pid ? claim : null;
}

export function noteStarting(m: Manifest, stage: number): void {
  const claim = heldHere(m);
  if (claim) replace(claimOf(m), JSON.stringify({ ...claim, stage }));
}

export function releaseStarting(m: Manifest): void {
  if (heldHere(m)) rmSync(claimOf(m), { force: true });
}

export function stillStarting(m: Manifest): Starting | null {
  const file = claimOf(m);
  const claim = read(file);
  if (claim === null) return null;
  if (abandoned(file, claim)) {
    setAsideIfAbandoned(file);
    return null;
  }
  return claim === 'unreadable' ? null : claim;
}

export function noteStopped(m: Manifest, stage: number): void {
  replace(stopMarkOf(m), JSON.stringify({ stage }));
}

export function wasStopped(m: Manifest, stage: number): boolean {
  const file = stopMarkOf(m);
  let marked: { stage?: number };
  try {
    marked = JSON.parse(readFileSync(file, 'utf8')) as { stage?: number };
  } catch {
    return false;
  }
  if (marked.stage !== stage) return false;
  rmSync(file, { force: true });
  return true;
}
