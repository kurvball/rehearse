import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync } from 'node:fs';
import path from 'node:path';

const [folder, port] = process.argv.slice(2);
if (!folder || !port) {
  console.error('Usage: node scripts/stage-demo.mjs <empty folder> <port>');
  process.exit(2);
}

const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'src', 'cli.ts');
const shop = path.join(root, 'test', 'fixtures', 'shop');
const env = { ...process.env, REHEARSE_MANIFEST: '' };
const git = (...args) =>
  execFileSync(
    'git',
    ['-C', folder, '-c', 'user.name=Rehearse', '-c', 'user.email=rehearse@example.invalid', ...args],
    { stdio: 'inherit' },
  );

if (!existsSync(path.join(root, 'dist', 'stage', 'client', 'main.js')))
  execFileSync(process.execPath, [path.join(root, 'scripts', 'build.mjs')], { stdio: 'inherit' });

cpSync(path.join(shop, 'base'), folder, { recursive: true });
git('init', '-q', '-b', 'main');
git('add', '-A');
git('commit', '-qm', 'The shop');
git('checkout', '-qb', 'change');
cpSync(path.join(shop, 'head'), folder, { recursive: true });
git('add', '-A');
git('commit', '-qm', 'A change with one of each verdict');

spawnSync(process.execPath, [cli, 'compare', '--base', 'main'], { cwd: folder, env, stdio: 'inherit' });

const stage = spawn(process.execPath, [cli, 'stage', '--port', port], { cwd: folder, env, stdio: 'inherit' });
const stopsWithItsGroup = () => undefined;
process.on('SIGINT', stopsWithItsGroup);
process.on('SIGTERM', stopsWithItsGroup);
stage.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
