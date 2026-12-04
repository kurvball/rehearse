import { spawn } from 'node:child_process';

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

export function sh(command: string, options: ExecOptions): Promise<Ran> {
  const begun = performance.now();
  const keep = options.keep ?? 2_000_000;
  return new Promise((resolve) => {
    const child = spawn(
      process.env.SHELL && !process.env.SHELL.endsWith('fish') ? process.env.SHELL : '/bin/sh',
      ['-c', command],
      {
        cwd: options.cwd,
        env: { ...process.env, ...options.env },
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: true,
      },
    );
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const clip = (s: string) => (s.length > keep ? s.slice(-keep) : s);
    child.stdout.setEncoding('utf8').on('data', (d: string) => (stdout = clip(stdout + d)));
    child.stderr.setEncoding('utf8').on('data', (d: string) => (stderr = clip(stderr + d)));
    const timer = options.timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          try {
            process.kill(-child.pid!, 'SIGKILL');
          } catch {
            child.kill('SIGKILL');
          }
        }, options.timeoutMs)
      : null;
    const done = (code: number | null) => {
      if (timer) clearTimeout(timer);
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
