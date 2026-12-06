import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, utimesSync } from 'node:fs';
import path from 'node:path';
import { RehearseError, errorText, usage } from '../errors.ts';
import {
  commitOf,
  folderNamed,
  git,
  gitOr,
  isDirty,
  preparedMark,
  preparedOnce,
  topOf,
} from '../git/index.ts';
import type { Manifest, Repository } from '../manifest/index.ts';
import { checkoutKey, runningServices, stateDir } from '../services/index.ts';

export interface Copy {
  path: string;
  ref: string | null;
  commit: string | null;
  dirty: boolean;
}

export type Copies = Record<string, Copy>;

export const repositoriesDir = (m: Manifest): string => path.join(stateDir(m.dir), 'repositories');

const cloneOf = (m: Manifest, name: string): string => path.join(repositoriesDir(m), `${name}.git`);

const copiesOf = (m: Manifest, name: string): string => path.join(repositoriesDir(m), name);

const WITH_CREDENTIALS = /(?<=:\/\/)[^/@\s]+@/g;

const withoutCredentials = (text: string): string => text.replace(WITH_CREDENTIALS, '');

const usedHere = new Set<string>();

function cloned(m: Manifest, r: Repository, progress: (line: string) => void): string {
  const clone = cloneOf(m, r.name);
  const from = withoutCredentials(r.from);
  if (existsSync(clone)) {
    if (gitOr(clone, ['config', '--get', 'remote.origin.url']) !== r.from) {
      progress(`${r.name} now comes from ${from}.`);
      git(clone, ['remote', 'set-url', 'origin', r.from]);
    }
    const fetched = gitOr(clone, [
      'fetch',
      '--quiet',
      '--prune',
      'origin',
      '+refs/heads/*:refs/heads/*',
      '+refs/tags/*:refs/tags/*',
    ]);
    if (fetched === null)
      progress(`Rehearse couldn't fetch ${r.name} from ${from}, so it uses what it fetched before.`);
    return clone;
  }
  mkdirSync(repositoriesDir(m), { recursive: true });
  progress(`Cloning ${r.name} from ${from}`);
  const into = `${clone}.${process.pid}.cloning`;
  rmSync(into, { recursive: true, force: true });
  try {
    git(repositoriesDir(m), ['clone', '--bare', '--quiet', r.from, into]);
    renameSync(into, clone);
  } catch (error) {
    rmSync(into, { recursive: true, force: true });
    if (!existsSync(clone))
      throw new RehearseError(
        'git',
        withoutCredentials(`Rehearse can't clone ${r.name} from ${r.from}: ${errorText(error)}`),
      );
  }
  return clone;
}

const baseOf = (clone: string, r: Repository): string =>
  r.base ?? gitOr(clone, ['symbolic-ref', '--short', 'HEAD']) ?? 'main';

const dirtyIn = (folder: string): boolean => {
  const status = gitOr(folder, ['status', '--porcelain', '--untracked-files=all']);
  return status === null || status !== '';
};

export async function copyOf(
  m: Manifest,
  name: string,
  given: string | null,
  forSet: string,
  progress: (line: string) => void,
  cwd: string = process.cwd(),
): Promise<Copy> {
  const r = m.repositories[name];
  if (!r) throw new RehearseError('usage', `There is no repository “${name}” in the manifest.`, { exit: 2 });
  const folder = given === null ? null : folderNamed(given, cwd);
  if (folder !== null) return { path: folder, ref: null, commit: commitOf(folder), dirty: dirtyIn(folder) };
  const clone = cloned(m, r, progress);
  const ref = given ?? baseOf(clone, r);
  const commit = commitOf(clone, ref);
  if (commit === null)
    throw new RehearseError(
      'git',
      `${ref} isn't a branch, tag or commit of ${name} (${withoutCredentials(r.from)}).${r.base === null && given === null ? ' Say its base in rehearse.yaml.' : ''}`,
    );
  const dir = path.join(copiesOf(m, name), `${commit.slice(0, 12)}@${checkoutKey(forSet)}`);
  if (!existsSync(dir)) {
    mkdirSync(copiesOf(m, name), { recursive: true });
    progress(`Checking out ${name} at ${ref} (${commit.slice(0, 12)}) into ${dir}`);
    gitOr(clone, ['worktree', 'prune']);
    git(clone, ['worktree', 'add', '--detach', dir, commit]);
  }
  await preparedOnce(dir, { prepare: r.prepare, seed: m.seed, given: `${name} at ${ref}` }, progress);
  const now = new Date();
  utimesSync(dir, now, now);
  usedHere.add(path.resolve(dir));
  evictCopies(m, name);
  return { path: dir, ref, commit, dirty: isDirty(dir) };
}

export function evictCopies(m: Manifest, name: string): string[] {
  const root = copiesOf(m, name);
  if (!existsSync(root)) return [];
  const dirs = readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => path.join(root, d.name))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  const gone: string[] = [];
  const clone = cloneOf(m, name);
  const inUse = [
    ...usedHere,
    ...runningServices(m.dir).flatMap((r) => (r.root === undefined ? [] : [r.root])),
  ];
  for (const dir of dirs.slice(m.budget.checkouts * 2)) {
    if (inUse.some((k) => path.resolve(k) === path.resolve(dir))) continue;
    if (existsSync(clone)) gitOr(clone, ['worktree', 'remove', '--force', dir]);
    rmSync(dir, { recursive: true, force: true });
    rmSync(preparedMark(dir), { force: true });
    gone.push(dir);
  }
  if (existsSync(clone)) gitOr(clone, ['worktree', 'prune']);
  return gone;
}

const A_REPOSITORY_NAMED = /^([A-Za-z_][A-Za-z0-9_-]*)=(.+)$/;

export function refsOf(given: readonly string[], flag: string): Record<string, string> {
  const refs: Record<string, string> = {};
  for (const value of given) {
    const named = A_REPOSITORY_NAMED.exec(value);
    if (!named)
      throw usage(
        `--${flag} takes a repository's name, = and a ref or folder, as in api=feature-x: not “${value}”.`,
      );
    const [, name = '', ref = ''] = named;
    if (name in refs) throw usage(`--${flag} names ${name} twice.`);
    refs[name] = ref;
  }
  return refs;
}

export function refuseUnknownRepositories(m: Manifest, given: Readonly<Record<string, string>>): void {
  for (const name of Object.keys(given))
    if (!(name in m.repositories))
      throw usage(
        `There is no repository “${name}”${Object.keys(m.repositories).length ? `: the manifest names ${Object.keys(m.repositories).join(', ')}` : ' in the manifest'}.`,
      );
}

export async function copiesFor(
  m: Manifest,
  given: Readonly<Record<string, string>>,
  forSet: string,
  progress: (line: string) => void,
  cwd: string = process.cwd(),
): Promise<Copies> {
  refuseUnknownRepositories(m, given);
  const out: Copies = {};
  for (const name of Object.keys(m.repositories))
    out[name] = await copyOf(m, name, given[name] ?? null, topOf(forSet) ?? forSet, progress, cwd);
  return out;
}

export const pinnedOf = (copies: Readonly<Copies>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(copies).map(([name, c]) => [name, c.ref === null ? c.path : (c.commit ?? c.path)]),
  );

export const rootsOf = (copies: Readonly<Copies> | undefined): Record<string, string> =>
  Object.fromEntries(Object.entries(copies ?? {}).map(([name, c]) => [name, c.path]));
