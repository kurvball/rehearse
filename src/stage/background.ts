import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RehearseError, usage } from '../errors.ts';
import { endTree, tail } from '../exec.ts';
import type { Manifest } from '../manifest/index.ts';
import { alive, stateDir } from '../services/index.ts';
import { runningStage, STOP_HEADER, type RunningStage } from './server.ts';

export const STAGE_STEPS = ['start', 'status', 'stop'] as const;
export type StageStep = (typeof STAGE_STEPS)[number];
export const isStageStep = (word: string | undefined): word is StageStep =>
  (STAGE_STEPS as readonly string[]).includes(word ?? '');

export const STAGE_START_FLAGS = [
  'base',
  'head',
  'base-repository',
  'head-repository',
  'port',
  'announce',
  'announce-from',
  'said',
] as const;

export interface StageShown {
  url: string;
  port: number;
  pid: number;
  since: string | null;
  base: string | null;
  head: string | null;
}

export interface StageState {
  v: 1;
  step: StageStep;
  running: boolean;
  stage: StageShown | null;
}

export interface StageUpOptions {
  manifest: Manifest;
  cwd?: string;
  base?: string | null;
  head?: string | null;
  baseRepositories?: Readonly<Record<string, string>>;
  headRepositories?: Readonly<Record<string, string>>;
  port?: number | null;
  announce?: string | null;
  announceFrom?: 'changesets' | null;
  said?: readonly string[];
  progress?: (line: string) => void;
  signal?: AbortSignal;
}

export const STARTED_FOR = 'REHEARSE_STAGE_FOR';

const STARTS_WITHIN_MS = 600_000;
const STOPS_WITHIN_MS = 120_000;
const ENDS_AFTER_A_KILL_WITHIN_MS = 10_000;
const ASKS_WITHIN_MS = 5_000;
const LOOKS_EVERY_MS = 200;
const ONLY_THIS_USER_READS = 0o600;
const INTERRUPTED_EXITS = [130, 143];

const here = fileURLToPath(import.meta.url);
const cliFile = path.join(path.dirname(here), '..', `cli${path.extname(here)}`);

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const shown = (s: RunningStage): StageShown => ({
  url: s.url,
  port: s.port,
  pid: s.pid,
  since: s.since,
  base: s.base,
  head: s.head,
});

function argvOf(o: StageUpOptions): string[] {
  const argv = [cliFile, 'stage', '--manifest', o.manifest.file];
  const given: [string, string | number | null | undefined][] = [
    ['base', o.base],
    ['head', o.head],
    ['port', o.port],
    ['announce', o.announce],
    ['announce-from', o.announceFrom],
  ];
  for (const [flag, value] of given)
    if (value !== null && value !== undefined) argv.push(`--${flag}`, String(value));
  for (const [flag, refs] of [
    ['base-repository', o.baseRepositories],
    ['head-repository', o.headRepositories],
  ] as const)
    for (const [name, ref] of Object.entries(refs ?? {})) argv.push(`--${flag}`, `${name}=${ref}`);
  for (const id of o.said ?? []) argv.push('--said', id);
  return argv;
}

function linesSince(log: string, from: number, progress: (line: string) => void): number {
  let text: string;
  try {
    text = readFileSync(log, 'utf8');
  } catch {
    return from;
  }
  const end = text.lastIndexOf('\n') + 1;
  if (end <= from) return from;
  for (const line of text.slice(from, end).split('\n')) if (line.trim()) progress(line);
  return end;
}

interface Starting {
  by: number;
  stage: number | null;
}

const startingFileOf = (m: Manifest): string => path.join(stateDir(m.dir), 'stage-starting.json');

function readStarting(m: Manifest): Starting | null {
  try {
    return JSON.parse(readFileSync(startingFileOf(m), 'utf8')) as Starting;
  } catch {
    return null;
  }
}

function claimStarting(m: Manifest): boolean {
  mkdirSync(stateDir(m.dir), { recursive: true });
  for (let tries = 0; tries < 2; tries++) {
    try {
      writeFileSync(startingFileOf(m), JSON.stringify({ by: process.pid, stage: null }), {
        flag: 'wx',
        mode: ONLY_THIS_USER_READS,
      });
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const other = readStarting(m);
      if (other && alive(other.by)) return false;
      rmSync(startingFileOf(m), { force: true });
    }
  }
  return false;
}

const noteStarting = (m: Manifest, stage: number): void =>
  writeFileSync(startingFileOf(m), JSON.stringify({ by: process.pid, stage }), {
    mode: ONLY_THIS_USER_READS,
  });

function releaseStarting(m: Manifest): void {
  if (readStarting(m)?.by === process.pid) rmSync(startingFileOf(m), { force: true });
}

async function endedWithin(pid: number, ms: number): Promise<boolean> {
  const begun = Date.now();
  while (alive(pid) && Date.now() - begun < ms) await pause(LOOKS_EVERY_MS);
  return !alive(pid);
}

export async function stageState(m: Manifest): Promise<StageState> {
  const s = await runningStage(m);
  return { v: 1, step: 'status', running: s !== null, stage: s && shown(s) };
}

export async function stageUp(o: StageUpOptions): Promise<StageState> {
  const m = o.manifest;
  const other = await runningStage(m);
  if (other)
    throw usage(
      `A stage already runs for this repository at ${other.url} (pid ${other.pid}): rehearse stage stop stops it.`,
    );
  if (!claimStarting(m))
    throw usage(
      'Another stage is starting for this repository: ask again in a moment, or rehearse stage stop stops it.',
    );
  const ended = { exited: false, interrupted: false, stopped: false };
  let pid: number | undefined;
  const interrupt = () => {
    ended.interrupted = true;
    if (pid !== undefined && !ended.exited) endTree(pid, 'SIGTERM');
  };
  try {
    const logs = path.join(stateDir(m.dir), 'logs');
    mkdirSync(logs, { recursive: true });
    const log = path.join(logs, 'stage.log');
    const out = openSync(log, 'w');
    const child = spawn(process.execPath, argvOf(o), {
      cwd: o.cwd ?? m.dir,
      env: { ...process.env, [STARTED_FOR]: String(process.pid) },
      detached: true,
      windowsHide: true,
      stdio: ['ignore', out, out],
    });
    closeSync(out);
    child.unref();
    child.once('exit', (code, signal) => {
      ended.exited = true;
      ended.stopped = signal !== null || INTERRUPTED_EXITS.includes(code ?? 0);
    });
    child.once('error', () => (ended.exited = true));
    pid = child.pid;
    if (pid !== undefined) noteStarting(m, pid);
    o.signal?.addEventListener('abort', interrupt, { once: true });
    if (o.signal?.aborted) interrupt();
    const begun = Date.now();
    let read = 0;
    let up: RunningStage | null = null;
    while (!up && !ended.exited && !ended.interrupted && Date.now() - begun < STARTS_WITHIN_MS) {
      await pause(LOOKS_EVERY_MS);
      if (o.progress) read = linesSince(log, read, o.progress);
      const s = await runningStage(m);
      if (s && s.pid === pid) up = s;
    }
    if (up && !ended.interrupted) return { v: 1, step: 'start', running: true, stage: shown(up) };
    if (pid !== undefined && !ended.exited) {
      endTree(pid, 'SIGTERM');
      if (!(await endedWithin(pid, ENDS_AFTER_A_KILL_WITHIN_MS))) endTree(pid, 'SIGKILL');
    }
    if (ended.interrupted || ended.stopped)
      throw new RehearseError('stage', 'The stage was stopped before it started.');
    throw new RehearseError(
      'stage',
      `The stage didn't start: ${tail(readFileSync(log, 'utf8')) || (ended.exited ? 'it said nothing' : `it wasn't up after ${STARTS_WITHIN_MS / 60_000} minutes`)}`,
    );
  } finally {
    o.signal?.removeEventListener('abort', interrupt);
    releaseStarting(m);
  }
}

async function askedToStop(s: RunningStage): Promise<'stopping' | 'refused' | 'unanswered'> {
  if (!s.secret) return 'unanswered';
  try {
    const r = await fetch(new URL('/api/stop', s.url), {
      method: 'POST',
      headers: { [STOP_HEADER]: s.secret, 'content-type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(ASKS_WITHIN_MS),
    });
    await r.body?.cancel();
    return r.ok ? 'stopping' : r.status === 403 ? 'refused' : 'unanswered';
  } catch {
    return 'unanswered';
  }
}

async function stoppedWhileStarting(m: Manifest): Promise<void> {
  const starting = readStarting(m);
  if (!starting?.stage || !alive(starting.by) || !alive(starting.stage)) return;
  endTree(starting.stage, 'SIGTERM');
  if (!(await endedWithin(starting.stage, STOPS_WITHIN_MS))) endTree(starting.stage, 'SIGKILL');
}

export async function stageDown(m: Manifest): Promise<StageState> {
  const s = await runningStage(m);
  if (!s) {
    await stoppedWhileStarting(m);
    return { v: 1, step: 'stop', running: false, stage: null };
  }
  const asked = await askedToStop(s);
  if (asked === 'refused')
    throw new RehearseError(
      'stage',
      `The stage at ${s.url} refused to stop: the secret in .rehearse/stage.json isn't its own.`,
    );
  if (asked === 'unanswered') endTree(s.pid, 'SIGTERM');
  if (!(await endedWithin(s.pid, STOPS_WITHIN_MS))) {
    endTree(s.pid, 'SIGKILL');
    if (!(await endedWithin(s.pid, ENDS_AFTER_A_KILL_WITHIN_MS)))
      throw new RehearseError('stage', `The stage (pid ${s.pid}) didn't stop.`);
  }
  return { v: 1, step: 'stop', running: false, stage: shown(s) };
}
