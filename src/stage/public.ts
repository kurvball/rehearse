import { accessSync, closeSync, constants, openSync, readSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { gitOr } from '../git/index.ts';

const SEPARATOR = String.raw`(?:\\?\/|\\\\?|%2f)`;
const ENDS_A_NAME = String.raw`\/\\\s'"\x60:;,()<>\[\]{}|&`;
const NAME = String.raw`(?:(?!%2f)[^${ENDS_A_NAME}])+`;
const ANYONES_HOME = new RegExp(
  [
    String.raw`(?:[a-z]:|(?:${SEPARATOR}mnt)?${SEPARATOR}[a-z])?${SEPARATOR}users${SEPARATOR}${NAME}`,
    String.raw`(?:${SEPARATOR}(?:var|export|data))?${SEPARATOR}home${SEPARATOR}${NAME}`,
    String.raw`${SEPARATOR}root(?=${SEPARATOR}|$|[${ENDS_A_NAME}])`,
  ].join('|'),
  'gi',
);
const IMAGE_NAMES = /\.(png|jpe?g|webp|gif)$/i;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const asItReallyIs = (dir: string): string => {
  try {
    return realpathSync(dir);
  } catch {
    return path.resolve(dir);
  }
};

const spellingsOf = (dir: string): string[] => {
  const forward = dir.replaceAll('\\', '/');
  return [
    dir,
    forward,
    forward.replaceAll('/', '\\/'),
    dir.replaceAll('\\', '\\\\'),
    encodeURIComponent(forward),
  ];
};

const wholeFolder = (spelled: string): RegExp =>
  new RegExp(
    `${spelled.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll('%2F', '%2[Ff]')}(?!\\w|[.-]\\w)`,
    'g',
  );

export function placeholdersFor(folders: readonly (readonly [string, string])[]): <T>(value: T) => T {
  const each = [...folders, [homedir(), '~'] as const].flatMap(([dir, name]) =>
    [path.resolve(dir), asItReallyIs(dir)].flatMap(spellingsOf).map((spelled) => [spelled, name] as const),
  );
  const longestFirst = [...new Map(each)]
    .filter(([spelled]) => spelled.length > 1)
    .sort(([a], [b]) => b.length - a.length)
    .map(([spelled, name]) => [wholeFolder(spelled), name] as const);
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

export function textScrubbed(bytes: Buffer, placed: (text: string) => string): Buffer {
  const asUtf8 = bytes.toString('utf8');
  const encoding = Buffer.from(asUtf8, 'utf8').equals(bytes) ? 'utf8' : 'latin1';
  return Buffer.from(placed(bytes.toString(encoding)), encoding);
}

function unchangedSinceItsCommit(checkout: string, inside: string): boolean {
  const committed = gitOr(checkout, ['rev-parse', '--verify', '--quiet', `HEAD:./${inside}`]);
  return (
    committed !== null &&
    gitOr(checkout, ['hash-object', '--', inside]) === committed &&
    gitOr(checkout, ['diff', '--quiet', 'HEAD', '--', inside]) !== null &&
    gitOr(checkout, ['diff', '--quiet', '--cached', 'HEAD', '--', inside]) !== null
  );
}

export function publishableFrom(o: {
  state: string;
  checkouts: readonly string[];
}): (file: string) => string | null {
  const runs = asItReallyIs(path.join(o.state, 'runs')) + path.sep;
  const checkouts = [...new Set(o.checkouts.map(asItReallyIs))].sort((a, b) => b.length - a.length);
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
    return unchangedSinceItsCommit(checkout, path.relative(checkout, real).split(path.sep).join('/'))
      ? real
      : null;
  };
}
