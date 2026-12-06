import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkoutFor, folderNamed, infoOf } from '../src/git/index.ts';
import { loadManifest } from '../src/manifest/index.ts';
import { gitIn, scratch } from './helpers.ts';

const INSTALLS_UNLESS_ALREADY_THERE = `import { existsSync, linkSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const here = process.cwd();
const store = process.argv[2];
if (existsSync('node_modules/dep/index.js') && existsSync('packages/app/node_modules/dep')) {
  console.log('already there');
  process.exit(0);
}
for (const dir of ['node_modules/dep', 'node_modules/.bin', 'node_modules/.vite', 'packages/app/node_modules'])
  mkdirSync(dir, { recursive: true });
writeFileSync('node_modules/dep/index.js', 'export default 1;\\n');
linkSync(path.join(store, 'shared.js'), 'node_modules/dep/shared.js');
writeFileSync('node_modules/.bin/dep', '#!/bin/sh\\nexec node "' + here + '/node_modules/dep/index.js"\\n', { mode: 0o755 });
writeFileSync('node_modules/.vite/cached.json', '{}');
symlinkSync(path.join(here, 'node_modules/dep'), 'packages/app/node_modules/dep');
writeFileSync('installed.txt', 'installed');
`;

const REFUSES_A_NODE_MODULES_IT_DIDNT_MAKE = `import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
if (existsSync('node_modules')) process.exit(3);
mkdirSync('node_modules/dep', { recursive: true });
writeFileSync('node_modules/dep/index.js', 'export default 2;\\n');
`;

function repoWithALockfile() {
  const store = scratch({ 'shared.js': 'export const shared = true;\n' });
  const repo = scratch({
    '.gitignore': 'node_modules\n.rehearse\ninstalled.txt\n',
    'package.json': '{ "name": "repo", "private": true }\n',
    'packages/app/package.json': '{ "name": "app", "private": true }\n',
    'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
    'install.mjs': INSTALLS_UNLESS_ALREADY_THERE,
    'rehearse.yaml': `base: main\nprepare: node install.mjs ${store}\n`,
  });
  gitIn(repo, 'init', '-q', '-b', 'main');
  gitIn(repo, 'add', '-A');
  gitIn(repo, 'commit', '-qm', 'One');
  const commit = (file: string, text: string, message: string) => {
    writeFileSync(path.join(repo, file), text);
    gitIn(repo, 'add', '-A');
    gitIn(repo, 'commit', '-qm', message);
    return gitIn(repo, 'rev-parse', 'HEAD').toString().trim();
  };
  return { repo, store, commit, m: loadManifest(path.join(repo, 'rehearse.yaml')) };
}

describe('preparing a base checkout', () => {
  it('seeds it from the newest prepared checkout with the same lockfile, so prepare has little left to do', async () => {
    const { repo, store, commit, m } = repoWithALockfile();
    const said: string[] = [];
    const progress = (line: string) => said.push(line);
    const first = await checkoutFor(m, repo, 'main', progress);
    expect(readFileSync(path.join(first.path, 'installed.txt'), 'utf8')).toBe('installed');
    const moved = commit('README.md', 'A change that keeps the lockfile.\n', 'Two');
    const next = await checkoutFor(m, repo, moved, progress);
    expect(said.some((l) => l.startsWith(`Seeded 2 node_modules folders from ${first.path}`))).toBe(true);
    expect(existsSync(path.join(next.path, 'installed.txt'))).toBe(false);
    const dep = (at: string, file: string) => path.join(at, 'node_modules', 'dep', file);
    expect(readFileSync(dep(next.path, 'index.js'), 'utf8')).toBe('export default 1;\n');
    expect(statSync(dep(next.path, 'shared.js')).ino).toBe(statSync(path.join(store, 'shared.js')).ino);
    writeFileSync(dep(next.path, 'index.js'), 'changed on the new checkout only\n');
    expect(readFileSync(dep(first.path, 'index.js'), 'utf8')).toBe('export default 1;\n');
    expect(readFileSync(path.join(next.path, 'node_modules', '.bin', 'dep'), 'utf8')).toContain(
      `${next.path}/node_modules/dep/index.js`,
    );
    expect(statSync(path.join(next.path, 'node_modules', '.bin', 'dep')).mode & 0o111).not.toBe(0);
    const linked = path.join(next.path, 'packages', 'app', 'node_modules', 'dep');
    expect(lstatSync(linked).isSymbolicLink()).toBe(true);
    expect(readlinkSync(linked)).toBe(path.join(next.path, 'node_modules', 'dep'));
    expect(existsSync(path.join(next.path, 'node_modules', '.vite'))).toBe(false);
  });

  it('prepares from nothing when the manifest turns seeding off', async () => {
    const { repo, commit, m } = repoWithALockfile();
    const said: string[] = [];
    await checkoutFor(m, repo, 'main', () => undefined);
    const moved = commit('README.md', 'A change that keeps the lockfile.\n', 'Two');
    const next = await checkoutFor({ ...m, seed: false }, repo, moved, (line) => said.push(line));
    expect(said.some((l) => l.startsWith('Seeded'))).toBe(false);
    expect(readFileSync(path.join(next.path, 'installed.txt'), 'utf8')).toBe('installed');
  });

  it('prepares from nothing when the lockfile changed', async () => {
    const { repo, commit, m } = repoWithALockfile();
    const said: string[] = [];
    await checkoutFor(m, repo, 'main', () => undefined);
    const moved = commit('pnpm-lock.yaml', "lockfileVersion: '9.0'\npackages: {}\n", 'Another lockfile');
    const next = await checkoutFor(m, repo, moved, (line) => said.push(line));
    expect(said.some((l) => l.startsWith('Seeded'))).toBe(false);
    expect(readFileSync(path.join(next.path, 'installed.txt'), 'utf8')).toBe('installed');
  });

  it('prepares again from nothing when prepare fails on what was seeded', async () => {
    const { repo, commit, m } = repoWithALockfile();
    const said: string[] = [];
    await checkoutFor(m, repo, 'main', () => undefined);
    const moved = commit(
      'install.mjs',
      REFUSES_A_NODE_MODULES_IT_DIDNT_MAKE,
      'An install that wants a clean slate',
    );
    const next = await checkoutFor(m, repo, moved, (line) => said.push(line));
    expect(
      said.some((l) => l.startsWith(`Preparing ${next.path} again, without the seeded dependencies`)),
    ).toBe(true);
    expect(readFileSync(path.join(next.path, 'node_modules', 'dep', 'index.js'), 'utf8')).toBe(
      'export default 2;\n',
    );
    expect(existsSync(`${next.path}.prepared`)).toBe(true);
  });
});

describe('whether a checkout is dirty', () => {
  it('sets aside what an overlay writes, however many slashes end its folder, and quickly', () => {
    const dir = scratch({
      'rehearse.yaml': "overlay:\n  - { from: kept, to: 'generated///' }\n",
      'kept/a.txt': 'a',
      '.gitignore': '.rehearse\n',
    });
    gitIn(dir, 'init', '-q', '-b', 'main');
    gitIn(dir, 'add', '-A');
    gitIn(dir, 'commit', '-qm', 'Kept');
    writeFileSync(path.join(dir, 'generated.txt'), '');
    gitIn(dir, 'add', 'generated.txt');
    gitIn(dir, 'commit', '-qm', 'A file whose name starts like the overlay');
    const m = loadManifest(path.join(dir, 'rehearse.yaml'));
    mkdirSync(path.join(dir, 'generated'));
    writeFileSync(path.join(dir, 'generated', 'b.txt'), 'b');
    expect(infoOf(m, dir, null).dirty).toBe(false);
    writeFileSync(path.join(dir, 'generated.txt'), 'changed');
    expect(infoOf(m, dir, null).dirty).toBe(true);
    const started = performance.now();
    expect(
      infoOf({ ...m, overlay: [{ from: 'kept', to: `${'/'.repeat(100_000)}x` }] }, dir, null).dirty,
    ).toBe(true);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe('a checkout named by its folder', () => {
  it('may be written with backslashes or a drive letter, as on Windows, and a ref is never taken for one', () => {
    const dir = scratch();
    expect(folderNamed('main', dir)).toBeNull();
    expect(folderNamed('feature/basket', dir)).toBeNull();
    for (const given of ['C:\\work\\shop', 'd:/shop', '..\\shop', '.\\shop', '~\\shop', '\\shop'])
      expect(() => folderNamed(given, dir)).toThrow(/There is no checkout at/);
  });
});
