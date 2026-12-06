import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { RehearseError } from '../errors.ts';
import { sh, tail } from '../exec.ts';
import type { Manifest } from '../manifest/index.ts';
import type { CheckoutInfo } from '../run/index.ts';
import { stateDir } from '../services/index.ts';
import { commitOf, git, gitOr, topOf } from './git.ts';
import { preparedMark, seedDependencies, unseed } from './seed.ts';

export const checkoutsDir = (m: Manifest): string => path.join(stateDir(m.dir), 'checkouts');

const withoutTrailingSlashes = (given: string): string => {
  let end = given.length;
  while (end > 0 && given[end - 1] === '/') end--;
  return given.slice(0, end);
};

export function dirtyOf(m: Manifest, checkout: string): boolean {
  const status = gitOr(checkout, ['status', '--porcelain', '--untracked-files=all']);
  if (status === null) return true;
  const rehearsesOwnFiles = [
    ...m.overlay.map((o) => withoutTrailingSlashes(o.to)),
    path.relative(checkout, stateDir(m.dir)).split(path.sep).join('/'),
  ];
  return status
    .split('\n')
    .filter(Boolean)
    .map((line) => line.slice(3).replace(/^"|"$/g, ''))
    .some((file) => !rehearsesOwnFiles.some((i) => i && (file === i || file.startsWith(`${i}/`))));
}

export function infoOf(m: Manifest, checkout: string, ref: string | null): CheckoutInfo {
  return { path: checkout, ref, commit: commitOf(checkout), dirty: dirtyOf(m, checkout) };
}

export function overlay(m: Manifest, checkout: string): void {
  for (const o of m.overlay) {
    if (!existsSync(o.from)) throw new RehearseError('overlay', `The overlay ${o.from} isn't there.`);
    const to = path.resolve(checkout, o.to);
    mkdirSync(path.dirname(to), { recursive: true });
    cpSync(o.from, to, { recursive: true });
  }
}

const NAMED_AS_A_FOLDER = /^(?:\.{1,2}(?:[\\/]|$)|[\\/]|~[\\/]|[a-z]:[\\/])/i;

export type Tree = { folder: string } | { repo: string; commit: string };

export function folderNamed(given: string, cwd: string = process.cwd()): string | null {
  if (!NAMED_AS_A_FOLDER.test(given)) return null;
  const asPath = path.resolve(cwd, given.replace(/^~(?=[\\/])/, homedir()));
  if (!existsSync(asPath) || !statSync(asPath).isDirectory())
    throw new RehearseError('no_checkout', `There is no checkout at ${asPath}.`);
  return topOf(asPath) ?? asPath;
}

export function locate(repo: string, given: string, cwd: string = process.cwd()): Tree {
  const folder = folderNamed(given, cwd);
  if (folder !== null) return { folder };
  const commit = commitOf(repo, given);
  if (!commit)
    throw new RehearseError(
      'git',
      `${given} isn't a commit Rehearse can find in ${repo}.${existsSync(path.resolve(cwd, given)) ? ` To mean the folder, write ./${given}.` : ''}`,
    );
  return { repo: topOf(repo) ?? repo, commit };
}

export async function preparedOnce(
  dir: string,
  how: { prepare: string | null; seed: boolean; given: string },
  progress: (line: string) => void,
): Promise<void> {
  const { prepare, given } = how;
  if (!prepare || existsSync(preparedMark(dir))) return;
  const seeded = how.seed ? seedDependencies(dir, progress) : [];
  progress(`Preparing ${dir}: ${prepare}`);
  let ran = await sh(prepare, { cwd: dir, timeoutMs: 30 * 60_000 });
  if (ran.code !== 0 && seeded.length > 0) {
    progress(`Preparing ${dir} again, without the seeded dependencies: ${prepare}`);
    unseed(seeded);
    ran = await sh(prepare, { cwd: dir, timeoutMs: 30 * 60_000 });
  }
  if (ran.code !== 0)
    throw new RehearseError(
      'prepare',
      `Preparing ${given} failed (${prepare}): ${tail(ran.stderr || ran.stdout) || `exit ${ran.code}`}`,
    );
  writeFileSync(preparedMark(dir), `${new Date().toISOString()}\n`);
}

export async function checkoutFor(
  m: Manifest,
  repo: string,
  given: string,
  progress: (line: string) => void,
  keep: readonly string[] = [],
  cwd: string = process.cwd(),
): Promise<{ path: string; ref: string | null }> {
  const found = locate(repo, given, cwd);
  if ('folder' in found) return { path: found.folder, ref: null };
  const { commit } = found;
  const dir = path.join(checkoutsDir(m), commit.slice(0, 12));
  if (!existsSync(dir)) {
    mkdirSync(checkoutsDir(m), { recursive: true });
    progress(`Checking out ${given} (${commit.slice(0, 12)}) into ${dir}`);
    gitOr(repo, ['worktree', 'prune']);
    git(repo, ['worktree', 'add', '--detach', dir, commit]);
  }
  await preparedOnce(dir, { prepare: m.prepare, seed: m.seed, given }, progress);
  const now = new Date();
  utimesSync(dir, now, now);
  evict(m, repo, [dir, ...keep]);
  return { path: dir, ref: given };
}

export function evict(m: Manifest, repo: string, keep: readonly string[] = []): string[] {
  const root = checkoutsDir(m);
  if (!existsSync(root)) return [];
  const dirs = readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => path.join(root, d.name))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  const gone: string[] = [];
  for (const dir of dirs.slice(m.budget.checkouts)) {
    if (keep.some((k) => path.resolve(k) === path.resolve(dir))) continue;
    gitOr(repo, ['worktree', 'remove', '--force', dir]);
    rmSync(dir, { recursive: true, force: true });
    rmSync(preparedMark(dir), { force: true });
    gone.push(dir);
  }
  gitOr(repo, ['worktree', 'prune']);
  return gone;
}
