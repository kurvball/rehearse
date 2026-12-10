import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { PIECE_FILE } from './csf.ts';

export type FoundBy = 'named' | 'convention';

export interface Found {
  file: string;
  by: FoundBy;
}

const EXTENSIONS = ['ts', 'mts', 'js', 'mjs', 'cts', 'cjs'];

export const CONFIG_CONVENTIONS: readonly string[] = ['vite', 'vitest'].flatMap((name) =>
  EXTENSIONS.map((ext) => `${name}.config.${ext}`),
);

export const STYLES_CONVENTIONS: readonly string[] = ['src/styles.css', 'src/index.css'];

export const cacheDirOf = (dir: string, state: string): string =>
  path.join(state, 'pieces', createHash('sha256').update(path.resolve(dir)).digest('hex').slice(0, 16));

export const SKIPPED_FOLDERS: ReadonlySet<string> = new Set(['node_modules', 'dist', 'out']);

const isFile = (file: string): boolean => {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
};

const named = (dir: string, file: string): Found => ({ file: path.resolve(dir, file), by: 'named' });

export function findConfig(dir: string, given?: string | null): Found | null {
  if (given) return named(dir, given);
  for (const name of CONFIG_CONVENTIONS) {
    const file = path.join(dir, name);
    if (isFile(file)) return { file, by: 'convention' };
  }
  return null;
}

function exportedStyles(dir: string): string | null {
  let manifest: unknown;
  try {
    manifest = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
  } catch {
    return null;
  }
  const exports = (manifest as { exports?: unknown } | null)?.exports;
  if (!exports || typeof exports !== 'object' || Array.isArray(exports)) return null;
  const entries = Object.entries(exports as Record<string, unknown>);
  const target = (value: unknown): string | null => {
    if (typeof value === 'string') return value;
    if (value && typeof value === 'object') {
      const v = value as Record<string, unknown>;
      return target(v.style ?? v.import ?? v.default);
    }
    return null;
  };
  const preferred = ['./styles.css', './style.css', './styles', './style'];
  const ordered = [
    ...preferred.flatMap((key) => entries.filter(([k]) => k === key)),
    ...entries.filter(([k]) => !preferred.includes(k) && k.endsWith('.css')),
  ];
  for (const [, value] of ordered) {
    const file = target(value);
    if (file && file.endsWith('.css') && !file.includes('*') && isFile(path.join(dir, file)))
      return path.join(dir, file);
  }
  return null;
}

export function findStyles(dir: string, given?: string | null): Found | null {
  if (given) return named(dir, given);
  const exported = exportedStyles(dir);
  if (exported) return { file: exported, by: 'convention' };
  for (const name of STYLES_CONVENTIONS) {
    const file = path.join(dir, name);
    if (isFile(file)) return { file, by: 'convention' };
  }
  return null;
}

export interface Frame {
  config?: string | null;
  styles?: string | null;
  preview?: string | null;
}

export function framesOf(dir: string, frame: Frame): string[] {
  return [
    findConfig(dir, frame.config ?? null)?.file,
    findStyles(dir, frame.styles ?? null)?.file,
    frame.preview ? path.resolve(dir, frame.preview) : undefined,
  ].filter((file): file is string => file !== undefined);
}

export function findPieces(dir: string): string[] {
  const found: string[] = [];
  const walk = (relative: string) => {
    let entries;
    try {
      entries = readdirSync(path.join(dir, relative), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const child = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!SKIPPED_FOLDERS.has(entry.name)) walk(child);
      } else if (entry.isFile() && PIECE_FILE.test(entry.name)) found.push(child);
    }
  };
  if (existsSync(dir)) walk('');
  return found.sort();
}
