import { readFileSync } from 'node:fs';
import { KINDS, type Kind, type Manifest } from '../manifest/index.ts';
import { filesOf, type ScenarioFile } from './files.ts';
import type { Refused, Scenario } from './scenario.ts';
import { areaOf } from './area.ts';

export interface KindReader {
  kind: Kind;
  read(file: ScenarioFile, text: string, ctx: ReadContext): Scenario[];
}

export interface ReadContext {
  manifest: Manifest;
  checkout: string;
  area: string;
}

const readers = new Map<Kind, KindReader>();

export function registerReader(reader: KindReader): void {
  readers.set(reader.kind, reader);
}

export interface Read {
  scenarios: Scenario[];
  refused: Refused[];
}

export async function readScenarios(
  m: Manifest,
  checkout: string,
  kinds: readonly Kind[] = KINDS,
): Promise<Read> {
  await (await import('../kinds/index.ts')).loadKinds();
  const out: Read = { scenarios: [], refused: [] };
  for (const kind of kinds) {
    const reader = readers.get(kind);
    for (const f of filesOf(m, kind, checkout)) {
      if (!reader) {
        out.refused.push({ file: f.file, says: `Rehearse has no reader for ${kind} scenarios yet.` });
        continue;
      }
      let text: string;
      try {
        text = readFileSync(f.abs, 'utf8');
      } catch (error) {
        out.refused.push({ file: f.file, says: `Rehearse can't read it: ${(error as Error).message}` });
        continue;
      }
      try {
        out.scenarios.push(...reader.read(f, text, { manifest: m, checkout, area: areaOf(m, checkout, f) }));
      } catch (error) {
        const e = error as { line?: number; says?: string; message?: string };
        out.refused.push({
          file: f.file,
          ...(e.line !== undefined && { line: e.line }),
          says: e.says ?? e.message ?? String(error),
        });
      }
    }
  }
  const seen = new Map<string, Scenario>();
  for (const s of out.scenarios) {
    const twice = seen.get(s.id);
    if (twice)
      out.refused.push({
        file: s.file,
        ...(s.line !== null && { line: s.line }),
        says: `Two scenarios have the id “${s.id}”.`,
      });
    else seen.set(s.id, s);
  }
  out.scenarios = [...seen.values()];
  return out;
}
