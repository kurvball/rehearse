import { readdirSync, type Dirent } from 'node:fs';
import path from 'node:path';

export const NEVER_WALKED = new Set([
  'node_modules',
  '.git',
  'dist',
  'out',
  'build',
  'target',
  '.rehearse',
  'coverage',
  '.turbo',
  '.next',
  '.astro',
  '__pycache__',
  '.venv',
]);

const escape = (c: string) => c.replace(/[.+^$()|\\]/g, '\\$&');

export function globToRegExp(glob: string): RegExp {
  let out = '';
  let i = 0;
  let braces = 0;
  while (i < glob.length) {
    const c = glob[i]!;
    if (c === '*') {
      if (glob[i + 1] === '*') {
        const slashAfter = glob[i + 2] === '/';
        out += slashAfter ? '(?:.*/)?' : '.*';
        i += slashAfter ? 3 : 2;
        continue;
      }
      out += '[^/]*';
    } else if (c === '?') out += '[^/]';
    else if (c === '{') {
      braces += 1;
      out += '(?:';
    } else if (c === '}' && braces > 0) {
      braces -= 1;
      out += ')';
    } else if (c === ',' && braces > 0) out += '|';
    else if (c === '[') {
      const end = glob.indexOf(']', i + 1);
      if (end < 0) out += '\\[';
      else {
        out += `[${glob
          .slice(i + 1, end)
          .replace(/^!/, '^')
          .replace(/\\/g, '\\\\')}]`;
        i = end;
      }
    } else out += escape(c);
    i += 1;
  }
  return new RegExp(`^${out}$`);
}

export function globRoot(glob: string): string {
  const parts = glob.split('/');
  const fixed: string[] = [];
  for (const part of parts.slice(0, -1)) {
    if (/[*?{[]/.test(part)) break;
    fixed.push(part);
  }
  return fixed.join('/');
}

export const toPosix = (p: string): string => p.split(path.sep).join('/');

export function findFiles(root: string, globs: readonly string[], limit = 20_000): string[] {
  const found = new Set<string>();
  for (const glob of globs) {
    const clean = glob.replace(/^\.\//, '');
    const re = globToRegExp(clean);
    const start = globRoot(clean);
    const walk = (relative: string) => {
      if (found.size >= limit) return;
      let entries: Dirent[];
      try {
        entries = readdirSync(path.join(root, relative), { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        const child = relative ? `${relative}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          if (NEVER_WALKED.has(entry.name)) continue;
          walk(child);
        } else if (entry.isFile() && re.test(child)) found.add(child);
      }
    };
    walk(start);
  }
  return [...found].sort();
}

export const matches = (file: string, globs: readonly string[]): boolean =>
  globs.some((g) => globToRegExp(g.replace(/^\.\//, '')).test(file));
