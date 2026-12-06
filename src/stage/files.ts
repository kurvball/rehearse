import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import path from 'node:path';
import { PACKAGE_ROOT } from '../version.ts';
import { fail } from './http.ts';

export const BUILT_PAGE = path.join(PACKAGE_ROOT, 'dist', 'stage', 'client');
const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
};

const realFolder = (dir: string): string[] => {
  try {
    return [realpathSync(dir) + path.sep];
  } catch {
    return [];
  }
};

const inGitsOwnFolder = (inside: string): boolean => inside.split(path.sep).includes('.git');

const realOrItself = (file: string): string => {
  try {
    return realpathSync(file);
  } catch {
    return path.resolve(file);
  }
};

export function fileThePageMayShow(
  file: string,
  keptOrCompared: readonly string[],
  withheld: readonly string[] = [],
): string | null {
  let real: string;
  try {
    real = realpathSync(file);
  } catch {
    return null;
  }
  const root = keptOrCompared.flatMap(realFolder).find((r) => real.startsWith(r));
  if (!root || inGitsOwnFolder(real.slice(root.length))) return null;
  if (withheld.map(realOrItself).some((w) => real === w || real.startsWith(w + path.sep))) return null;
  return statSync(real).isFile() ? real : null;
}

export function serveFile(
  res: ServerResponse,
  wanted: string,
  keptOrCompared: readonly string[],
  withheld: readonly string[] = [],
): void {
  const file = fileThePageMayShow(wanted, keptOrCompared, withheld);
  if (!file) return fail(res, 404, 'not_found', 'No such file here.');
  res.writeHead(200, {
    'content-type': TYPES[path.extname(file)] ?? 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(readFileSync(file));
}

export function servePage(res: ServerResponse, pathname: string): void {
  const name = pathname === '/' ? 'index.html' : pathname.slice(1);
  const file = path.join(BUILT_PAGE, name);
  if (!file.startsWith(BUILT_PAGE + path.sep) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(
      existsSync(BUILT_PAGE)
        ? 'Not found\n'
        : 'The stage’s page isn’t built: run `pnpm build` in Rehearse.\n',
    );
    return;
  }
  res.writeHead(200, {
    'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
    'cache-control': 'no-store',
  });
  res.end(readFileSync(file));
}
