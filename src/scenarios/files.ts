import path from 'node:path';
import { KIND_BLOCK, type Kind, type Manifest, type PathEntry } from '../manifest/index.ts';
import { findFiles, toPosix } from './glob.ts';

export interface ScenarioFile {
  kind: Kind;
  file: string;
  abs: string;
  from: PathEntry['from'];
  covers: string[];
}

export function filesOf(m: Manifest, kind: Kind, checkout: string): ScenarioFile[] {
  const out = new Map<string, ScenarioFile>();
  for (const entry of m.scenarios[KIND_BLOCK[kind]].paths) {
    const root = entry.from === 'manifest' ? m.dir : checkout;
    for (const file of findFiles(root, [entry.glob])) {
      const abs = path.resolve(root, file);
      const rel = toPosix(entry.from === 'manifest' ? path.relative(m.dir, abs) : file);
      const id = `${entry.from}:${rel}`;
      const known = out.get(id);
      if (known) known.covers.push(...entry.covers);
      else
        out.set(id, {
          kind,
          file: rel.startsWith('.') ? rel : entry.from === 'manifest' ? `./${rel}` : rel,
          abs,
          from: entry.from,
          covers: [...entry.covers],
        });
    }
  }
  return [...out.values()].sort((a, b) => a.file.localeCompare(b.file));
}
