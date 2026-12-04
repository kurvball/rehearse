import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { alive, stateDir } from '../services/index.ts';

export interface Driving {
  driver: 'service' | 'browser';
  service: string | null;
  checkout: string;
  port?: number;
  pid?: number;
  secret?: string;
  started?: boolean;
  since: string;
}

const ONLY_THIS_USER_READS_ITS_SECRET = 0o600;

const fileOf = (manifestDir: string) => path.join(stateDir(manifestDir), 'drive.json');

export function readDriving(manifestDir: string): Driving | null {
  const file = fileOf(manifestDir);
  if (!existsSync(file)) return null;
  try {
    const d = JSON.parse(readFileSync(file, 'utf8')) as Driving;
    if (d.driver === 'browser' && (!d.pid || !alive(d.pid))) {
      rmSync(file, { force: true });
      return null;
    }
    return d;
  } catch {
    return null;
  }
}

export function writeDriving(manifestDir: string, d: Driving): void {
  mkdirSync(stateDir(manifestDir), { recursive: true });
  writeFileSync(fileOf(manifestDir), `${JSON.stringify(d, null, 2)}\n`, {
    mode: ONLY_THIS_USER_READS_ITS_SECRET,
  });
}

export const forgetDriving = (manifestDir: string): void => rmSync(fileOf(manifestDir), { force: true });
