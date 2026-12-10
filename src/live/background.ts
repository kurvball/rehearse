import { spawn } from 'node:child_process';
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RehearseError, usage } from '../errors.ts';
import { endTree } from '../exec.ts';
import type { Manifest } from '../manifest/index.ts';
import { alive, stateDir } from '../services/index.ts';
import type { Side, TryEvent } from './events.ts';

export const TRY_STEPS = ['start', 'events', 'point', 'stop'] as const;
export type TryStep = (typeof TRY_STEPS)[number];

export const TRY_STEP_FLAGS: Readonly<Record<TryStep, readonly string[]>> = {
  start: ['service', 'base', 'on', 'world', 'as'],
  events: ['since', 'wait'],
  point: [],
  stop: [],
};

export const TRY_STEP_WORDS: Readonly<Record<TryStep, string | null>> = {
  start: 'scenario',
  events: null,
  point: 'side',
  stop: null,
};

export const isTryStep = (word: string | undefined): word is TryStep =>
  (TRY_STEPS as readonly (string | undefined)[]).includes(word);

export interface TryEvents {
  v: 1;
  events: TryEvent[];
  next: number;
  ended: boolean;
}

export interface Trying {
  pid: number;
  port: number | null;
  secret: string | null;
  since: string;
}

export interface BackgroundTry {
  manifest: Manifest;
  scenario: string | null;
  service: string | null;
  base: string | null;
  checkout: string | null;
  world: string | null;
  as: string | null;
  cwd: string;
  devtools: Record<Side, number> | null;
  scale: number | null;
  progress: (line: string) => void;
}

export const SECRET_HEADER = 'x-rehearse-try';
const ONLY_THIS_USER_READS = 0o600;
const STARTS_WITHIN_MS = 15 * 60_000;
const ENDS_WITHIN_MS = 30_000;
const ANSWERS_WITHIN_MS = 2_000;
const LOOKS_EVERY_MS = 100;

const here = fileURLToPath(import.meta.url);
const daemonFile = path.join(path.dirname(here), `daemon${path.extname(here)}`);

const dirOf = (m: Manifest): string => path.join(stateDir(m.dir), 'try');
export const eventsFileOf = (m: Manifest): string => path.join(dirOf(m), 'events.jsonl');
const tryingFileOf = (m: Manifest): string => path.join(dirOf(m), 'trying.json');
export const logFileOf = (m: Manifest): string => path.join(dirOf(m), 'try.log');

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function readOrNull<T>(file: string): T | null {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

export function forgetTrying(m: Manifest, pid: number): void {
  if (readOrNull<Trying>(tryingFileOf(m))?.pid === pid) rmSync(tryingFileOf(m), { force: true });
}

export function readTrying(m: Manifest): Trying | null {
  const t = readOrNull<Trying>(tryingFileOf(m));
  if (!t || alive(t.pid)) return t;
  forgetTrying(m, t.pid);
  return null;
}

export function writeTrying(m: Manifest, t: Trying): void {
  const file = tryingFileOf(m);
  const writing = `${file}.${process.pid}`;
  writeFileSync(writing, JSON.stringify(t), { mode: ONLY_THIS_USER_READS });
  renameSync(writing, file);
}

function claimTrying(m: Manifest): boolean {
  mkdirSync(dirOf(m), { recursive: true });
  const t: Trying = { pid: process.pid, port: null, secret: null, since: new Date().toISOString() };
  try {
    writeFileSync(tryingFileOf(m), JSON.stringify(t), { mode: ONLY_THIS_USER_READS, flag: 'wx' });
    return true;
  } catch {
    return false;
  }
}

function beginEvents(m: Manifest): void {
  writeFileSync(eventsFileOf(m), '', { mode: ONLY_THIS_USER_READS });
  writeFileSync(logFileOf(m), '', { mode: ONLY_THIS_USER_READS });
}

export const forgetEvents = (m: Manifest): void => rmSync(eventsFileOf(m), { force: true });

export const keepEvent = (file: string, event: TryEvent): void =>
  appendFileSync(file, `${JSON.stringify(event)}\n`);

function eventsIn(m: Manifest): TryEvent[] | null {
  const file = eventsFileOf(m);
  if (!existsSync(file)) return null;
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.pop();
  return lines.flatMap((line) => {
    try {
      return [JSON.parse(line) as TryEvent];
    } catch {
      return [];
    }
  });
}

const NONE_STARTED = (): RehearseError =>
  new RehearseError('no_try', 'No live try has started here: `rehearse try start` starts one.');

function allEvents(m: Manifest): TryEvent[] {
  const seen = eventsIn(m);
  if (!seen) throw NONE_STARTED();
  if (seen.at(-1)?.type === 'ended' || readTrying(m)) return seen;
  const again = eventsIn(m) ?? [];
  if (again.at(-1)?.type === 'ended') return again;
  const ended: TryEvent = {
    v: 1,
    type: 'ended',
    why: 'stopped',
    side: null,
    says: 'The live try’s process ended without saying why.',
  };
  const file = eventsFileOf(m);
  const brokenOff = !readFileSync(file, 'utf8').endsWith('\n') && readFileSync(file, 'utf8') !== '';
  appendFileSync(file, `${brokenOff ? '\n' : ''}${JSON.stringify(ended)}\n`);
  return [...again, ended];
}

export function eventsSince(m: Manifest, since: number): TryEvents {
  const all = allEvents(m);
  return { v: 1, events: all.slice(since), next: all.length, ended: all.at(-1)?.type === 'ended' };
}

export async function eventsWithin(m: Manifest, since: number, waitMs: number): Promise<TryEvents> {
  const until = Date.now() + waitMs;
  for (;;) {
    const now = eventsSince(m, since);
    if (now.events.length > 0 || now.ended || Date.now() >= until) return now;
    await pause(LOOKS_EVERY_MS);
  }
}

interface Answer {
  ok: boolean;
  code?: string;
  says?: string;
}

const STILL_OPENING = (): RehearseError =>
  usage('The live try is still opening: ask again once `rehearse try start` has answered.');

async function asked(t: Trying, what: string, body: object, ms: number): Promise<Answer | null> {
  return fetch(`http://127.0.0.1:${t.port}/${what}`, {
    method: 'POST',
    headers: { [SECRET_HEADER]: t.secret ?? '', 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(ms),
  })
    .then(async (r) => (r.ok ? ((await r.json()) as Answer) : null))
    .catch(() => null);
}

async function stillThere(m: Manifest): Promise<Trying | null> {
  const t = readTrying(m);
  if (!t || t.port === null || (await asked(t, 'alive', {}, ANSWERS_WITHIN_MS))?.ok) return t;
  forgetTrying(m, t.pid);
  return null;
}

async function ask(m: Manifest, what: 'point' | 'stop', body: object = {}): Promise<void> {
  const t = readTrying(m);
  if (!t) throw new RehearseError('no_try', 'No live try is running here: `rehearse try start` starts one.');
  if (t.port === null) throw STILL_OPENING();
  const said = await asked(t, what, body, ENDS_WITHIN_MS);
  if (!said) {
    forgetTrying(m, t.pid);
    throw new RehearseError('no_try', 'The live try ended before it could answer.');
  }
  if (!said.ok) throw new RehearseError(said.code ?? 'usage', said.says ?? `The live try couldn't ${what}.`);
}

export async function pointInTheBackground(m: Manifest, side: Side): Promise<TryEvents> {
  const before = eventsSince(m, 0).next;
  await ask(m, 'point', { side });
  return eventsSince(m, before);
}

export async function stopInTheBackground(m: Manifest): Promise<TryEvents> {
  const before = eventsSince(m, 0).next;
  const t = readTrying(m);
  if (!t) return eventsSince(m, before);
  await ask(m, 'stop');
  const begun = Date.now();
  while (alive(t.pid) && Date.now() - begun < ENDS_WITHIN_MS) await pause(LOOKS_EVERY_MS);
  return eventsSince(m, before);
}

function endIt(pid: number | undefined): void {
  if (pid === undefined) return;
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    return;
  }
}

function argvOf(o: BackgroundTry): string[] {
  const argv = [daemonFile, '--manifest', o.manifest.file, '--cwd', o.cwd];
  const given: Record<string, string | null> = {
    scenario: o.scenario,
    service: o.service,
    base: o.base,
    on: o.checkout,
    world: o.world,
    as: o.as,
    devtools: o.devtools && `${o.devtools.base},${o.devtools.head}`,
    scale: o.scale === null ? null : String(o.scale),
  };
  for (const [flag, value] of Object.entries(given)) if (value !== null) argv.push(`--${flag}`, value);
  return argv;
}

const ALREADY = (t: Trying): RehearseError =>
  usage(`A live try is already running here, since ${t.since}: \`rehearse try stop\` ends it.`);

export async function startInTheBackground(o: BackgroundTry): Promise<TryEvents> {
  const m = o.manifest;
  const running = await stillThere(m);
  if (running) throw ALREADY(running);
  if (!claimTrying(m)) {
    const other = readTrying(m);
    throw other ? ALREADY(other) : usage('Another live try is starting here: ask again in a moment.');
  }
  beginEvents(m);
  const log = openSync(logFileOf(m), 'a');
  const child = spawn(process.execPath, argvOf(o), {
    cwd: o.checkout ?? m.dir,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', 'pipe', log],
  });
  closeSync(log);
  const interrupted = () => endIt(child.pid);
  process.once('SIGINT', interrupted);
  process.once('SIGTERM', interrupted);
  const told = await new Promise<{ word: string; rest: string }>((resolve) => {
    let partial = '';
    let said: { word: string; rest: string } | null = null;
    const timer = setTimeout(() => resolve({ word: 'late', rest: '' }), STARTS_WITHIN_MS);
    const finish = (word: string, rest: string) => {
      clearTimeout(timer);
      resolve({ word, rest });
    };
    child.stdout!.setEncoding('utf8').on('data', (d: string) => {
      const lines = `${partial}${d}`.split('\n');
      partial = lines.pop() ?? '';
      for (const line of lines) {
        const space = line.indexOf(' ');
        const word = space === -1 ? line : line.slice(0, space);
        const rest = space === -1 ? '' : line.slice(space + 1);
        if (word === 'progress') o.progress(rest);
        else if (word === 'ready') finish(word, rest);
        else if (word === 'failed') said = { word, rest };
      }
    });
    child.on('close', () => (said ? finish(said.word, said.rest) : finish('exited', '')));
  });
  process.off('SIGINT', interrupted);
  process.off('SIGTERM', interrupted);
  child.stdout!.destroy();
  child.unref();
  if (told.word === 'ready') return eventsSince(m, 0);
  forgetTrying(m, process.pid);
  if (told.word === 'failed') {
    const { code, says } = JSON.parse(told.rest) as { code: string; says: string };
    throw new RehearseError(code, says);
  }
  if (told.word === 'late' && child.pid) endTree(child.pid, 'SIGTERM');
  const lastWords = existsSync(logFileOf(m))
    ? readFileSync(logFileOf(m), 'utf8').trim().split('\n').slice(-3)
    : [];
  throw new RehearseError(
    'crashed',
    `The live try didn't start${told.word === 'late' ? ' within 15 minutes' : ''}${lastWords.length ? `: ${lastWords.join(' ')}` : '.'}`,
  );
}
