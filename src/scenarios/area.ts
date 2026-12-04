import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Manifest } from '../manifest/index.ts';
import type { ScenarioFile } from './files.ts';
import { toPosix } from './glob.ts';

export const PACKAGE_FILES = ['package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod'] as const;

export function packageDirOf(root: string, file: string): string | null {
  for (let at = path.dirname(path.resolve(root, file)); ; at = path.dirname(at)) {
    if (PACKAGE_FILES.some((p) => existsSync(path.join(at, p)))) return at;
    if (path.resolve(at) === path.resolve(root) || path.dirname(at) === at) return null;
  }
}

export function packageNameOf(dir: string): string | null {
  try {
    const name = (JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as { name?: unknown })
      .name;
    if (typeof name === 'string' && name) return name;
  } catch {
    return null;
  }
  return null;
}

export function areaOf(m: Manifest, checkout: string, f: ScenarioFile): string {
  if (f.from === 'manifest') return toPosix(path.dirname(f.file)).replace(/^\.\/?/, '') || 'scenarios';
  const dir = packageDirOf(checkout, f.file);
  if (dir && path.resolve(dir) !== path.resolve(checkout))
    return packageNameOf(dir) ?? toPosix(path.relative(checkout, dir));
  const parts = f.file.split('/');
  return parts.length > 2
    ? parts.slice(0, 2).join('/')
    : parts.length === 2
      ? parts[0]!
      : path.basename(m.dir);
}
