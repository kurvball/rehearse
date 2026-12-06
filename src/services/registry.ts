import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export interface Running {
  name: string;
  checkout: string;
  root?: string;
  pid: number;
  port: number | null;
  url: string | null;
  since: string;
  down: string | null;
  scratch: string | null;
  standins: string[];
  up?: string;
  env?: Record<string, string>;
  vars?: Record<string, string>;
  world?: string | null;
  daemon?: boolean;
  starting?: boolean;
}

export const stateDir = (manifestDir: string): string => path.join(manifestDir, '.rehearse');

const registryDir = (manifestDir: string) => path.join(stateDir(manifestDir), 'services');

export const checkoutKey = (checkout: string): string =>
  createHash('sha256').update(path.resolve(checkout)).digest('hex').slice(0, 10);

const fileOf = (manifestDir: string, name: string, checkout: string) =>
  path.join(registryDir(manifestDir), `${name}@${checkoutKey(checkout)}.json`);

export const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
};

export function remember(manifestDir: string, r: Running): void {
  const { env: _keptInMemoryOnly, ...onDisk } = r;
  const file = fileOf(manifestDir, r.name, r.checkout);
  const writing = `${file}.${process.pid}.writing`;
  mkdirSync(registryDir(manifestDir), { recursive: true });
  writeFileSync(writing, `${JSON.stringify(onDisk, null, 2)}\n`);
  renameSync(writing, file);
}

export function rememberIfStillUp(manifestDir: string, r: Running): void {
  const file = fileOf(manifestDir, r.name, r.checkout);
  try {
    const kept = JSON.parse(readFileSync(file, 'utf8')) as Running;
    if (kept.pid === r.pid && kept.since === r.since) remember(manifestDir, r);
  } catch {
    return;
  }
}

export function forget(manifestDir: string, name: string, checkout: string): void {
  rmSync(fileOf(manifestDir, name, checkout), { force: true });
}

const daemonOrStoppableByItsDown = (r: Running): boolean =>
  !r.starting && (Boolean(r.daemon) || r.down !== null);

export function runningServices(manifestDir: string): Running[] {
  let files: string[];
  try {
    files = readdirSync(registryDir(manifestDir)).filter((f) => f.endsWith('.json'));
  } catch {
    return [];
  }
  const out: Running[] = [];
  for (const f of files) {
    const file = path.join(registryDir(manifestDir), f);
    try {
      const r = JSON.parse(readFileSync(file, 'utf8')) as Running;
      if (alive(r.pid) || daemonOrStoppableByItsDown(r)) out.push(r);
      else rmSync(file, { force: true });
    } catch {
      rmSync(file, { force: true });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name) || a.since.localeCompare(b.since));
}

export const runningOf = (manifestDir: string, name: string, checkout: string): Running | null =>
  runningServices(manifestDir).find(
    (r) => r.name === name && path.resolve(r.checkout) === path.resolve(checkout),
  ) ?? null;
