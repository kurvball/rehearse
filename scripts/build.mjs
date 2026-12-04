import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tsc = path.join(root, 'node_modules', '.bin', 'tsc');
const run = (args) => execFileSync(tsc, args, { cwd: root, stdio: 'inherit' });

rmSync(path.join(root, 'dist'), { recursive: true, force: true });
run(['-p', 'tsconfig.json']);
const client = path.join(root, 'src', 'stage', 'client');
if (existsSync(path.join(client, 'tsconfig.json'))) {
  run(['-p', path.join(client, 'tsconfig.json')]);
  const out = path.join(root, 'dist', 'stage', 'client');
  mkdirSync(out, { recursive: true });
  for (const file of readdirSync(client))
    if (/\.(html|css|svg)$/.test(file)) cpSync(path.join(client, file), path.join(out, file));
}
chmodSync(path.join(root, 'dist', 'cli.js'), 0o755);
console.log('Built dist/.');
