import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { expect } from 'vitest';
import type { Finding } from '../src/detect/index.ts';
import { cli, gitIn, meets } from './helpers.ts';

export interface Detected {
  v: 1;
  file: string;
  replaced: boolean;
  detected: { base: string; findings: Finding[]; next: string[] };
}

export const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

export function committed(dir: string): string {
  gitIn(dir, 'init', '-q', '-b', 'main');
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'As it is');
  return dir;
}

export async function detectIn(dir: string, ...more: string[]) {
  const out = await cli(dir, 'init', '--detect', '--json', ...more);
  expect(out.code, out.text).toBe(0);
  meets('init', out.json);
  const validated = await cli(dir, 'validate', 'manifest', 'rehearse.yaml', '--json');
  expect(validated.json).toMatchObject({ ok: true });
  const checked = await cli(dir, 'check', '--json');
  expect(checked.code, checked.text).toBe(0);
  meets('check', checked.json);
  const text = readFileSync(path.join(dir, 'rehearse.yaml'), 'utf8');
  return {
    out: out.json as Detected,
    text,
    manifest: parse(text) as Record<string, unknown>,
    checked: checked.json as { scenarios: Record<string, number>; services: number },
  };
}

export const kinds = (findings: readonly Finding[], written: boolean): string[] =>
  findings.filter((f) => f.written === written).map((f) => (f.name ? `${f.kind} ${f.name}` : f.kind));

export const app = (scripts: Record<string, string>, more: Record<string, string> = {}) => ({
  'package.json': json({ name: 'app', private: true, scripts }),
  ...more,
});

export const REACT_AND_VITE = { react: '^19.0.0', vite: '^8.0.0' };
