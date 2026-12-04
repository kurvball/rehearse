import { readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { parse } from 'yaml';
import { gitOr, topOf } from '../git/index.ts';
import { findFiles, globToRegExp, NEVER_WALKED, toPosix } from '../scenarios/index.ts';

export type Manager = 'pnpm' | 'npm' | 'yarn' | 'bun';

export type PackageJson = Record<string, unknown>;

export interface Package {
  dir: string;
  file: string;
  name: string | null;
  json: PackageJson;
  scripts: Record<string, string>;
}

export interface Lockfile {
  dir: string;
  file: string;
  manager: Manager;
  install: string;
}

export interface Repository {
  root: string;
  prefix: string;
  git: boolean;
  files: readonly string[];
  packages: Package[];
  workspaces: boolean;
  lockfiles: Lockfile[];
  managerOf(dir: string): Manager;
  ignored(file: string): boolean;
}

const LOCKFILES: readonly (readonly [string, Manager])[] = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['package-lock.json', 'npm'],
  ['npm-shrinkwrap.json', 'npm'],
  ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
];

const INSTALL: Readonly<Record<Manager, (text: string) => string>> = {
  pnpm: () => 'pnpm install --frozen-lockfile --prefer-offline',
  npm: () => 'npm ci',
  yarn: (text) =>
    text.includes('# yarn lockfile v1') ? 'yarn install --frozen-lockfile' : 'yarn install --immutable',
  bun: () => 'bun install --frozen-lockfile',
};

const NOT_AN_APP = new Set(['test', 'tests', '__tests__', 'fixtures', 'examples', 'e2e']);
const FILE_LIMIT = 100_000;
const READ_LIMIT = 512 * 1024;
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];

export const joined = (...parts: string[]): string => {
  const at = path.posix.normalize(path.posix.join('.', ...parts.filter(Boolean)));
  return at === '.' ? '' : at;
};

export const within = (dir: string, file: string): boolean => dir === '' || file.startsWith(`${dir}/`);

export function readText(file: string): string | null {
  try {
    return statSync(file).size > READ_LIMIT ? null : readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

export const isFile = (file: string): boolean => {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
};

function readJson(file: string): PackageJson | null {
  const text = readText(file);
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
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

function lockfileIn(root: string, dir: string): Lockfile | null {
  for (const [name, manager] of LOCKFILES) {
    const file = joined(dir, name);
    const abs = path.join(root, file);
    if (isFile(abs)) return { dir, file, manager, install: INSTALL[manager](readText(abs) ?? '') };
  }
  return null;
}

function lockfilesOf(root: string, prefix: string, packages: Package[], workspaces: boolean): Lockfile[] {
  const above = prefix
    ? prefix.split('/').map((_, i) => Array.from({ length: i + 1 }, () => '..').join('/'))
    : [];
  const nearest = ['', ...above].map((dir) => lockfileIn(root, dir)).find((l) => l !== null);
  const own = workspaces ? [] : packages.filter((p) => p.dir).map((p) => lockfileIn(root, p.dir));
  return [nearest ?? null, ...own].filter((l): l is Lockfile => l !== null);
}

function managerOfJson(json: PackageJson | null): Manager | null {
  const said = typeof json?.packageManager === 'string' ? json.packageManager.split('@')[0] : null;
  return said === 'pnpm' || said === 'npm' || said === 'yarn' || said === 'bun' ? said : null;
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
  const lockfiles = lockfilesOf(root, prefix, packages, workspaces);
  const fallback = managerOfJson(rootJson) ?? 'npm';
  return {
    root,
    prefix,
    git,
    files,
    packages,
    workspaces,
    lockfiles,
    managerOf: (dir) =>
      lockfiles.filter((l) => l.dir.startsWith('..') || within(l.dir, joined(dir, 'x'))).at(-1)?.manager ??
      fallback,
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
