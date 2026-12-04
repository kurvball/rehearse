import { createRequire } from 'node:module';
import path from 'node:path';
import { parse } from 'yaml';
import { gitOr, topOf } from '../git/index.ts';
import { findFiles, globToRegExp, NEVER_WALKED, toPosix } from '../scenarios/index.ts';
import type { Finding } from './finding.ts';
import { lockIn, managerNamed, type Lockfile, type Manager } from './lockfiles.ts';
import { joined, readText, within } from './paths.ts';

export { isFile, joined, readText, within } from './paths.ts';
export type { Lockfile, Manager } from './lockfiles.ts';

export type PackageJson = Record<string, unknown>;

export interface Package {
  dir: string;
  file: string;
  name: string | null;
  json: PackageJson;
  scripts: Record<string, string>;
}

export interface Repository {
  root: string;
  prefix: string;
  git: boolean;
  files: readonly string[];
  packages: Package[];
  workspaces: boolean;
  lockfiles: Lockfile[];
  locking: Finding[];
  managerOf(dir: string): Manager;
  ignored(file: string): boolean;
}

const NOT_AN_APP = new Set(['test', 'tests', '__tests__', 'fixtures', 'examples', 'e2e']);
const FILE_LIMIT = 100_000;
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];

function readJson(file: string): PackageJson | null {
  const text = readText(file);
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as PackageJson) : null;
  } catch {
    return null;
  }
}

const stringsOf = (value: unknown): Record<string, string> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
      )
    : {};

export const dependenciesOf = (json: PackageJson): string[] =>
  DEPENDENCY_FIELDS.flatMap((field) => Object.keys(stringsOf(json[field])));

function listFiles(root: string, git: boolean): string[] {
  const listed = git ? gitOr(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']) : null;
  const files = listed === null ? findFiles(root, ['**/*'], FILE_LIMIT) : listed.split('\0');
  return [...new Set(files.filter(Boolean))]
    .filter((file) => !file.split('/').some((part) => NEVER_WALKED.has(part)))
    .sort();
}

function workspaceGlobs(root: string, json: PackageJson | null): string[] | null {
  const declared = json?.workspaces;
  const listed = Array.isArray(declared)
    ? declared
    : declared && typeof declared === 'object'
      ? (declared as { packages?: unknown }).packages
      : undefined;
  const fromYaml = (): unknown => {
    const text = readText(path.join(root, 'pnpm-workspace.yaml'));
    if (text === null) return undefined;
    try {
      return (parse(text) as { packages?: unknown } | null)?.packages;
    } catch {
      return undefined;
    }
  };
  const globs = Array.isArray(listed) ? listed : fromYaml();
  if (!Array.isArray(globs)) return null;
  const strings = globs.filter((g): g is string => typeof g === 'string');
  return strings.length ? strings : null;
}

export function packageAt(root: string, dir: string): Package | null {
  const file = joined(dir, 'package.json');
  const json = readJson(path.join(root, file));
  if (!json) return null;
  return {
    dir,
    file,
    name: typeof json.name === 'string' && json.name ? json.name : null,
    json,
    scripts: stringsOf(json.scripts),
  };
}

function packagesOf(root: string, files: readonly string[], globs: string[] | null): Package[] {
  const manifests = files.filter((f) => f === 'package.json' || f.endsWith('/package.json'));
  const chosen = globs
    ? manifests.filter((f) => {
        const matches = (g: string) => globToRegExp(joined(g.replace(/^!/, ''), 'package.json')).test(f);
        return (
          f === 'package.json' ||
          (globs.some((g) => !g.startsWith('!') && matches(g)) &&
            !globs.some((g) => g.startsWith('!') && matches(g)))
        );
      })
    : manifests.filter((f) => {
        const parts = f.split('/');
        return parts.length === 1 || (parts.length === 2 && !NOT_AN_APP.has(parts[0]!));
      });
  return [...new Set(chosen.map((f) => joined(path.posix.dirname(f))))]
    .map((dir) => packageAt(root, dir))
    .filter((p): p is Package => p !== null);
}

interface Locking {
  lockfiles: Lockfile[];
  managers: { dir: string; manager: Manager }[];
  findings: Finding[];
}

function lockingOf(root: string, prefix: string, packages: Package[], workspaces: boolean): Locking {
  const declaredAt = (dir: string) => managerNamed(packageAt(root, dir)?.json.packageManager);
  const rootDeclared = declaredAt('');
  const above = prefix
    ? prefix.split('/').map((_, i) => Array.from({ length: i + 1 }, () => '..').join('/'))
    : [];
  const nearest = ['', ...above]
    .map((dir) => ({ dir, locked: lockIn(root, dir, rootDeclared) }))
    .find((l) => l.locked.manager !== null);
  const own = workspaces
    ? []
    : packages
        .filter((p) => p.dir)
        .map((p) => ({ dir: p.dir, locked: lockIn(root, p.dir, declaredAt(p.dir) ?? rootDeclared) }))
        .filter((l) => l.locked.manager !== null);
  const all = [...(nearest ? [nearest] : []), ...own];
  return {
    lockfiles: all.flatMap((l) => (l.locked.lockfile ? [l.locked.lockfile] : [])),
    managers: all.map((l) => ({ dir: l.dir, manager: l.locked.manager! })),
    findings: all.flatMap((l) => (l.locked.finding ? [l.locked.finding] : [])),
  };
}

export function readRepository(root: string): Repository {
  const top = topOf(root);
  const git = top !== null;
  const prefix = git ? toPosix(path.relative(top, root)) : '';
  const files = listFiles(root, git);
  const rootJson = readJson(path.join(root, 'package.json'));
  const globs = workspaceGlobs(root, rootJson);
  const packages = packagesOf(root, files, globs);
  const workspaces = globs !== null;
  const locking = lockingOf(root, prefix, packages, workspaces);
  const fallback = managerNamed(rootJson?.packageManager) ?? 'npm';
  return {
    root,
    prefix,
    git,
    files,
    packages,
    workspaces,
    lockfiles: locking.lockfiles,
    locking: locking.findings,
    managerOf: (dir) =>
      locking.managers.filter((l) => l.dir.startsWith('..') || within(l.dir, joined(dir, 'x'))).at(-1)
        ?.manager ?? fallback,
    ignored: (file) => git && gitOr(root, ['check-ignore', '-q', file]) !== null,
  };
}

export function declares(repo: Repository, dir: string, name: string): boolean {
  for (let at = dir; ; at = joined(at, '..')) {
    const json = readJson(path.join(repo.root, at, 'package.json'));
    if (json && dependenciesOf(json).includes(name)) return true;
    if (at === '' || at.startsWith('..')) break;
  }
  try {
    createRequire(path.join(repo.root, dir, 'package.json')).resolve(`${name}/package.json`);
    return true;
  } catch {
    return false;
  }
}

export function defaultBranch(root: string): { branch: string; from: string; local: boolean } | null {
  const head = gitOr(root, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']);
  const local = (branch: string) =>
    gitOr(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]) !== null;
  if (head?.startsWith('origin/')) {
    const branch = head.slice('origin/'.length);
    return { branch, from: 'origin/HEAD', local: local(branch) };
  }
  for (const branch of ['main', 'master']) {
    if (local(branch)) return { branch, from: `refs/heads/${branch}`, local: true };
    if (gitOr(root, ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}`]) !== null)
      return { branch, from: `refs/remotes/origin/${branch}`, local: false };
  }
  return null;
}
