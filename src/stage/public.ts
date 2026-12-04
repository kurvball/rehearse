import { accessSync, closeSync, constants, openSync, readSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { gitOr } from '../git/index.ts';

const ANYONES_HOME = /(?<![\w.~-])(?:\/home\/|\/Users\/|[A-Za-z]:[\\/]Users[\\/])[^\\/\s'"`]+(?=[\\/])/g;
const IMAGE_NAMES = /\.(png|jpe?g|webp|gif)$/i;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const asItReallyIs = (dir: string): string => {
  try {
    return realpathSync(dir);
  } catch {
    return path.resolve(dir);
  }
};

const wholeFolder = (dir: string): RegExp =>
  new RegExp(`${dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w|[.-]\\w)`, 'g');

export function placeholdersFor(folders: readonly (readonly [string, string])[]): <T>(value: T) => T {
  const each = [...folders, [homedir(), '~'] as const].flatMap(([dir, name]) => [
    [path.resolve(dir), name] as const,
    [asItReallyIs(dir), name] as const,
  ]);
  const longestFirst = [...new Map(each)]
    .filter(([dir]) => dir.length > 1)
    .sort(([a], [b]) => b.length - a.length)
    .map(([dir, name]) => [wholeFolder(dir), name] as const);
  const text = (s: string): string =>
    longestFirst.reduce((t, [dir, name]) => t.replace(dir, () => name), s).replace(ANYONES_HOME, '~');
  const walk = (v: unknown): unknown =>
    typeof v === 'string'
      ? text(v)
      : Array.isArray(v)
        ? v.map(walk)
        : v && typeof v === 'object'
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [text(k), walk(x)]))
          : v;
  return <T>(value: T): T => walk(value) as T;
}

export function manifestPlaceholder(manifestDir: string, head: string): string {
  const inside = path.relative(asItReallyIs(head), asItReallyIs(manifestDir));
  if (inside.startsWith('..') || path.isAbsolute(inside)) return '{{manifest}}';
  return inside ? `{{checkout}}/${inside.split(path.sep).join('/')}` : '{{checkout}}';
}

function startsLikeAnImage(file: string): boolean {
  const start = Buffer.alloc(12);
  const fd = openSync(file, 'r');
  try {
    readSync(fd, start, 0, 12, 0);
  } finally {
    closeSync(fd);
  }
  return (
    start.subarray(0, 8).equals(PNG) ||
    (start[0] === 0xff && start[1] === 0xd8 && start[2] === 0xff) ||
    start.toString('latin1', 0, 4) === 'GIF8' ||
    (start.toString('latin1', 0, 4) === 'RIFF' && start.toString('latin1', 8, 12) === 'WEBP')
  );
}

export const anImage = (name: string, real: string): boolean =>
  IMAGE_NAMES.test(name) && startsLikeAnImage(real);

export const asPlainText = (name: string): string => (/\.txt$/i.test(name) ? name : `${name}.txt`);

export function publishableFrom(o: {
  state: string;
  checkouts: readonly string[];
}): (file: string) => string | null {
  const runs = asItReallyIs(path.join(o.state, 'runs')) + path.sep;
  const checkouts = [...new Set(o.checkouts.map(asItReallyIs))].sort((a, b) => b.length - a.length);
  const trackedIn = new Map<string, Set<string>>();
  const tracked = (checkout: string): Set<string> => {
    let known = trackedIn.get(checkout);
    if (!known) {
      known = new Set((gitOr(checkout, ['ls-files', '-z']) ?? '').split('\0').filter(Boolean));
      trackedIn.set(checkout, known);
    }
    return known;
  };
  return (file) => {
    let real: string;
    try {
      real = realpathSync(file);
      if (!statSync(real).isFile()) return null;
      accessSync(real, constants.R_OK);
    } catch {
      return null;
    }
    if (real.startsWith(runs)) return real;
    const checkout = checkouts.find((c) => real.startsWith(c + path.sep));
    if (!checkout) return null;
    return tracked(checkout).has(path.relative(checkout, real).split(path.sep).join('/')) ? real : null;
  };
}
