import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const RESERVED = new Set([
  '2da6b8469bef50bac52c74a888801564739c60191cebcd404b00d23e11e4aeaf',
  '162094c4d87101ff5aca2e655c39a40744052b4e1deb3f100391d45946db0bec',
  '8ba17dab9c42da0746392aa175b0062d63efde4345c12baf5736673eda70277c',
  'dab15e9fc243cf5ffc4f386f770b97e2b716e334e05972eb96dda08d107e1c96',
  '8aa77e6c635e3e956c30f54c0761517ddf804837082a96341b22e5e180f9aab4',
]);
const WORD = /\w+/g;
const seen = new Map<string, boolean>();

function reserved(word: string): boolean {
  const lower = word.toLowerCase();
  let hit = seen.get(lower);
  if (hit === undefined) {
    hit = RESERVED.has(createHash('sha256').update(lower).digest('hex'));
    seen.set(lower, hit);
  }
  return hit;
}

function columnsIn(line: string): number[] {
  return [...line.matchAll(WORD)].filter((match) => reserved(match[0])).map((match) => match.index + 1);
}

const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
  .split('\0')
  .filter((file) => file !== '' && existsSync(join(ROOT, file)));

const found = tracked.flatMap((file) => {
  if (columnsIn(file).length > 0) return [`${file}: its path`];
  const text = readFileSync(join(ROOT, file), 'utf8');
  if (text.includes('\0')) return [];
  return text.split('\n').flatMap((line, i) => columnsIn(line).map((column) => `${file}:${i + 1}:${column}`));
});

if (found.length > 0) {
  process.stderr.write(
    [
      ...found.map((place) => `${place} uses a name reserved for a private project.`),
      '',
      'Reword each with a neutral name. AGENTS.md says why some names are reserved.',
      '',
    ].join('\n'),
  );
  process.exit(1);
}
process.stdout.write(`No reserved names in ${tracked.length} tracked files.\n`);
