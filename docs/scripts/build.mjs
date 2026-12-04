// Builds the docs: syncs the changelog, SKILL.md and the schemas in, generates the CLI and JSON contract pages from the
// code (scripts/generate.ts), runs astro build and fails on any warning, and, for a site served under a path (GitHub Pages: DOCS_BASE, such as /rehearse, which Astro also gets as its base), moves
// every root link written in the pages under that path. Then it checks every internal link of what it will serve.
//
//   node scripts/build.mjs
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const docs = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(docs, 'dist');
const WARNING = /\[warn\]|warning/i;

function step(command, args) {
  const run = spawnSync(command, args, {
    cwd: docs,
    encoding: 'utf8',
    env: { ...process.env, FORCE_COLOR: '0' },
  });
  const said = `${run.stdout ?? ''}${run.stderr ?? ''}`;
  process.stdout.write(said);
  if (run.status !== 0) process.exit(run.status ?? 1);
  return said;
}

step(process.execPath, ['scripts/sync.mjs']);
step(process.execPath, ['scripts/generate.ts']);
const warnings = step('pnpm', ['exec', 'astro', 'build'])
  .split('\n')
  .filter((line) => WARNING.test(line));
if (warnings.length > 0) {
  process.stderr.write(`\nThe docs build warned, and a warning fails it:\n${warnings.join('\n')}\n`);
  process.exit(1);
}

const htmlUnder = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const at = path.join(dir, e.name);
    return e.isDirectory() ? htmlUnder(at) : e.name.endsWith('.html') ? [at] : [];
  });

const base = (process.env.DOCS_BASE ?? '').replace(/\/+$/, '');
if (base) {
  const rooted = new RegExp(`(href|src)="/(?!/|${base.slice(1)}/)`, 'g');
  let links = 0;
  for (const file of htmlUnder(dist)) {
    const text = readFileSync(file, 'utf8');
    const moved = text.replace(rooted, (_match, attribute) => {
      links += 1;
      return `${attribute}="${base}/`;
    });
    if (moved !== text) writeFileSync(file, moved);
  }
  process.stdout.write(`Moved ${links} links under ${base}/ for a site served there.\n`);
}

step(process.execPath, ['scripts/check-links.mjs', dist]);
