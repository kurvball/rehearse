import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(import.meta.url);
export const CLI_FILE = path.join(path.dirname(here), '..', `cli${path.extname(here)}`);

export interface Ran {
  json: unknown;
  stopped: boolean;
  lastWords: string;
}

export interface RunOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
  signal: AbortSignal;
  line(text: string): void;
}

const LAST_WORDS = 5;

function lastJsonLine(out: string): unknown {
  const line = out.trim().split('\n').at(-1) ?? '';
  try {
    return JSON.parse(line) as unknown;
  } catch {
    return null;
  }
}

export function runCommandLine(argv: readonly string[], o: RunOptions): Promise<Ran> {
  if (o.signal.aborted) return Promise.resolve({ json: null, stopped: true, lastWords: '' });
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI_FILE, ...argv], {
      cwd: o.cwd,
      env: o.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let partial = '';
    const said: string[] = [];
    const tell = (text: string) => {
      if (!text.trim()) return;
      said.push(text);
      if (said.length > LAST_WORDS) said.shift();
      o.line(text);
    };
    child.stdout.setEncoding('utf8').on('data', (d: string) => void (out += d));
    child.stderr.setEncoding('utf8').on('data', (d: string) => {
      const lines = `${partial}${d}`.split('\n');
      partial = lines.pop() ?? '';
      lines.forEach(tell);
    });
    const stopAsCtrlCDoes = () => void child.kill('SIGINT');
    o.signal.addEventListener('abort', stopAsCtrlCDoes, { once: true });
    const done = (lastWords: string) => {
      o.signal.removeEventListener('abort', stopAsCtrlCDoes);
      tell(partial);
      partial = '';
      resolve({ json: lastJsonLine(out), stopped: o.signal.aborted, lastWords });
    };
    child.on('error', (error) => done(error.message));
    child.on('close', () => done(said.join('\n')));
  });
}
