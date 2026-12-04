import path from 'node:path';
import type { Finding } from './finding.ts';
import { isFile, joined, readHead } from './paths.ts';

export type Manager = 'pnpm' | 'npm' | 'yarn' | 'bun';

export interface Lockfile {
  dir: string;
  file: string;
  manager: Manager;
  install: string;
}

export interface Locked {
  lockfile: Lockfile | null;
  manager: Manager | null;
  finding: Finding | null;
}

const LOCKFILES: readonly (readonly [string, Manager])[] = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['package-lock.json', 'npm'],
  ['npm-shrinkwrap.json', 'npm'],
  ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
];

const YARN_HEADER_BYTES = 512;

const INSTALL: Readonly<Record<Manager, (file: string) => string>> = {
  pnpm: () => 'pnpm install --frozen-lockfile --prefer-offline',
  npm: () => 'npm ci',
  yarn: (file) =>
    readHead(file, YARN_HEADER_BYTES).includes('# yarn lockfile v1')
      ? 'yarn install --frozen-lockfile'
      : 'yarn install --immutable',
  bun: () => 'bun install --frozen-lockfile',
};

export function managerNamed(packageManager: unknown): Manager | null {
  const said = typeof packageManager === 'string' ? packageManager.split('@')[0] : null;
  return said === 'pnpm' || said === 'npm' || said === 'yarn' || said === 'bun' ? said : null;
}

const and = (items: readonly string[]): string =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

export function lockIn(root: string, dir: string, declared: Manager | null): Locked {
  const found = LOCKFILES.map(([name, manager]) => ({ file: joined(dir, name), manager })).filter((f) =>
    isFile(path.join(root, f.file)),
  );
  if (found.length === 0) return { lockfile: null, manager: null, finding: null };
  const managers = [...new Set(found.map((f) => f.manager))];
  const chosen = declared ?? (managers.length === 1 ? managers[0]! : null);
  const mine = found.find((f) => f.manager === chosen);
  const files = (list: readonly { file: string }[]) => list.map((f) => f.file);
  if (chosen && mine) {
    const others = found.filter((f) => f.manager !== chosen);
    return {
      lockfile: { ...mine, dir, install: INSTALL[chosen](path.join(root, mine.file)) },
      manager: chosen,
      finding: others.length
        ? {
            kind: 'prepare',
            from: files(others).join(', '),
            written: false,
            why: `packageManager says ${chosen}, so prepare installs from ${mine.file} and leaves out ${and(files(others))}.`,
            next: `Remove ${and(files(others))} if ${chosen} is what this repository uses.`,
          }
        : null,
    };
  }
  return {
    lockfile: null,
    manager: chosen ?? found[0]!.manager,
    finding: {
      kind: 'prepare',
      from: files(found).join(', '),
      written: false,
      why: chosen
        ? `packageManager says ${chosen}, but the lockfile is ${and(files(found))}, so Rehearse can't tell how to install.`
        : `There are lockfiles for ${and(managers)}, and no packageManager in package.json says which one installs.`,
      next: chosen
        ? `Commit ${chosen}'s lockfile, or set packageManager to the manager ${and(files(found))} is for.`
        : "Remove the lockfiles you don't use, or set packageManager in package.json.",
    },
  };
}
