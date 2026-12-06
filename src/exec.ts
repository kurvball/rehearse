import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

export interface Ran {
  code: number | null;
  stdout: string;
  stderr: string;
  ms: number;
  timedOut: boolean;
}

export interface ExecOptions {
  cwd: string;
  env?: Record<string, string>;
  timeoutMs?: number;
  keep?: number;
  input?: string;
}

export interface Shell {
  file: string;
  args: string[];
  throughCmd: boolean;
}

export interface Machine {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  gitsSh: () => string | null;
}

let foundGitsSh: string | null | undefined;

function gitsShOnThisMachine(): string | null {
  if (foundGitsSh !== undefined) return foundGitsSh;
  const asked = spawnSync('git', ['--exec-path'], { encoding: 'utf8', windowsHide: true });
  foundGitsSh = asked.status === 0 ? shUnder(asked.stdout.trim()) : null;
  return foundGitsSh;
}

const GIT_IS_AT_MOST_LEVELS_UP = 4;

export function shUnder(gitsExecPath: string): string | null {
  let dir = path.resolve(gitsExecPath);
  for (let up = 0; up <= GIT_IS_AT_MOST_LEVELS_UP; up++, dir = path.dirname(dir)) {
    const found = path.join(dir, 'bin', 'sh.exe');
    if (existsSync(found)) return found;
  }
  return null;
}

const THIS_MACHINE: Machine = { platform: process.platform, env: process.env, gitsSh: gitsShOnThisMachine };

export function shellFor(command: string, how: { theirs?: boolean } = {}, on: Machine = THIS_MACHINE): Shell {
  if (on.platform === 'win32') {
    const gits = on.gitsSh();
    if (gits) return { file: gits, args: ['-c', command], throughCmd: false };
    return { file: command, args: [], throughCmd: true };
  }
  const shell = on.env.SHELL;
  return {
    file: how.theirs && shell && !shell.endsWith('fish') ? shell : '/bin/sh',
    args: ['-c', command],
    throughCmd: false,
  };
}

function signalled(pid: number, signal: NodeJS.Signals): boolean {
  try {
    process.kill(pid, signal);
    return true;
  } catch {
    return false;
  }
}

export function endTree(
  pid: number,
  signal: NodeJS.Signals,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (platform === 'win32')
    return (
      spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
        .status === 0
    );
  return signalled(-pid, signal) || signalled(pid, signal);
}

const runningHere = new Set<number>();

export function endWhatRunsHere(): void {
  for (const pid of runningHere) endTree(pid, 'SIGTERM');
}

export function sh(command: string, options: ExecOptions): Promise<Ran> {
  const begun = performance.now();
  const keep = options.keep ?? 2_000_000;
  const shell = shellFor(command, { theirs: true });
  return new Promise((resolve) => {
    const child = spawn(shell.file, shell.args, {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: true,
      windowsHide: true,
      shell: shell.throughCmd,
    });
    const pid = child.pid;
    if (pid !== undefined) runningHere.add(pid);
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const clip = (s: string) => (s.length > keep ? s.slice(-keep) : s);
    child.stdout.setEncoding('utf8').on('data', (d: string) => (stdout = clip(stdout + d)));
    child.stderr.setEncoding('utf8').on('data', (d: string) => (stderr = clip(stderr + d)));
    const timer = options.timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          if (pid === undefined || !endTree(pid, 'SIGKILL')) child.kill('SIGKILL');
        }, options.timeoutMs)
      : null;
    const done = (code: number | null) => {
      if (timer) clearTimeout(timer);
      if (pid !== undefined) runningHere.delete(pid);
      resolve({ code, stdout, stderr, ms: Math.round(performance.now() - begun), timedOut });
    };
    child.on('error', (error) => {
      stderr += String(error.message);
      done(127);
    });
    child.on('close', (code) => done(code));
    child.stdin.on('error', () => undefined);
    child.stdin.end(options.input ?? '');
  });
}

export const tail = (text: string, lines = 3, chars = 400): string =>
  text.trim().split('\n').slice(-lines).join(' ').slice(-chars);
