import { spawn } from 'node:child_process';

export interface Answer {
  code: number | null;
  out: string;
  err: string;
  missing: boolean;
}

const LONG_ENOUGH_TO_UNLOCK_MS = 120_000;

export function ask(
  command: string,
  args: readonly string[],
  o: { input?: string; env?: Record<string, string> } = {},
): Promise<Answer> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      env: { ...process.env, ...o.env },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), LONG_ENOUGH_TO_UNLOCK_MS);
    child.stdout.setEncoding('utf8').on('data', (d: string) => (out += d));
    child.stderr.setEncoding('utf8').on('data', (d: string) => (err += d));
    child.on('error', (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      resolve({ code: null, out: '', err: error.message, missing: error.code === 'ENOENT' });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, out, err, missing: false });
    });
    child.stdin.on('error', () => undefined);
    child.stdin.end(o.input ?? '');
  });
}

export const firstLine = (text: string): string => text.trim().split('\n')[0]?.trim() ?? '';
