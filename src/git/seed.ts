import { createHash } from 'node:crypto';
import {
  constants,
  copyFileSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { gitOr } from './git.ts';

const LOCKFILES = [
  'pnpm-lock.yaml',
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
] as const;

const CACHES_REBUILT_ON_DEMAND = new Set(['.cache', '.vite']);
const SMALL_ENOUGH_TO_REWRITE = 1_000_000;

export const preparedMark = (dir: string): string => `${dir}.prepared`;

function lockfilesOf(dir: string): string | null {
  const hash = createHash('sha256');
  let found = false;
  for (const name of LOCKFILES) {
    const file = path.join(dir, name);
    if (!existsSync(file)) continue;
    found = true;
    hash.update(`${name}\n`).update(readFileSync(file));
  }
  return found ? hash.digest('hex') : null;
}

function newestPreparedWithTheSameLockfile(dir: string): string | null {
  const wanted = lockfilesOf(dir);
  if (wanted === null) return null;
  const root = path.dirname(dir);
  const prepared = readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && path.join(root, d.name) !== dir)
    .map((d) => path.join(root, d.name))
    .filter((other) => existsSync(preparedMark(other)))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  return prepared.find((other) => lockfilesOf(other) === wanted) ?? null;
}

function packageFolders(dir: string): string[] {
  const listed = gitOr(dir, ['ls-files', '-z', '--', 'package.json', '*/package.json']) ?? '';
  return [
    ...new Set(
      listed
        .split('\0')
        .filter((f) => f && !f.split('/').includes('node_modules'))
        .map((f) => path.posix.dirname(f)),
    ),
  ];
}

const placedAgain = (text: string, from: string, to: string): string => text.split(from).join(to);

interface Roots {
  from: string;
  to: string;
}

function copyLink(from: string, to: string, roots: Roots): void {
  const target = readlinkSync(from);
  const inside = path.isAbsolute(target) && target.startsWith(`${roots.from}${path.sep}`);
  symlinkSync(inside ? path.join(roots.to, path.relative(roots.from, target)) : target, to);
}

function copyFileOver(from: string, to: string, roots: Roots, mayNameTheCheckout: boolean): void {
  const seen = lstatSync(from);
  if (mayNameTheCheckout && seen.size <= SMALL_ENOUGH_TO_REWRITE) {
    const text = readFileSync(from, 'utf8');
    if (text.includes(roots.from)) {
      writeFileSync(to, placedAgain(text, roots.from, roots.to), { mode: seen.mode & 0o7777 });
      return;
    }
  }
  if (seen.nlink > 1)
    try {
      linkSync(from, to);
      return;
    } catch {
      rmSync(to, { force: true });
    }
  copyFileSync(from, to, constants.COPYFILE_FICLONE);
}

function copyTree(from: string, to: string, roots: Roots): void {
  mkdirSync(to);
  const isBin = path.basename(from) === '.bin';
  const isModules = path.basename(from) === 'node_modules';
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    if (isModules && CACHES_REBUILT_ON_DEMAND.has(entry.name)) continue;
    const [a, b] = [path.join(from, entry.name), path.join(to, entry.name)];
    if (entry.isSymbolicLink()) copyLink(a, b, roots);
    else if (entry.isDirectory()) copyTree(a, b, roots);
    else if (entry.isFile()) copyFileOver(a, b, roots, isBin || (isModules && entry.name.startsWith('.')));
  }
}

export function seedDependencies(dir: string, progress: (line: string) => void): string[] {
  const from = newestPreparedWithTheSameLockfile(dir);
  if (from === null) return [];
  const seeded: string[] = [];
  for (const folder of packageFolders(dir)) {
    const source = path.join(from, folder, 'node_modules');
    const target = path.join(dir, folder, 'node_modules');
    if (!existsSync(source) || existsSync(target) || !existsSync(path.dirname(target))) continue;
    try {
      copyTree(source, target, { from, to: dir });
      seeded.push(target);
    } catch {
      rmSync(target, { recursive: true, force: true });
    }
  }
  if (seeded.length > 0)
    progress(
      `Seeded ${seeded.length} node_modules folder${seeded.length === 1 ? '' : 's'} from ${from}, prepared with the same lockfile.`,
    );
  return seeded;
}

export function unseed(seeded: readonly string[]): void {
  for (const dir of seeded) rmSync(dir, { recursive: true, force: true });
}
