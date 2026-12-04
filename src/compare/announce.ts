import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { RehearseError } from '../errors.ts';
import type { Tree } from '../git/index.ts';
import { readYaml, type Manifest } from '../manifest/index.ts';
import { globToRegExp } from '../scenarios/index.ts';
import { validate } from '../schema.ts';
import { stateDir } from '../services/index.ts';
import { announcedByChangesets } from './changesets.ts';

export interface Announced {
  scenario: string;
  why: string;
  from?: string;
}

export function readAnnouncement(file: string): Announced[] {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    throw new RehearseError(
      'announce',
      `Rehearse can't read the announcement ${file}: ${(error as Error).message}`,
    );
  }
  const read = readYaml(text, file);
  const invalid = validate('announce', read.value);
  if (invalid.length) {
    const line = read.lineOf(invalid[0]!.at, invalid[0]!.key);
    throw new RehearseError('announce', `${file}${line ? `:${line}` : ''}: ${invalid[0]!.says}`, {
      file,
      ...(line !== undefined && { line }),
    });
  }
  return (read.value as { changes: Announced[] }).changes;
}

export function announcementFor(id: string, announced: readonly Announced[]): Announced | null {
  return (
    announced.find(
      (a) => a.scenario === id || (/[*?{[]/.test(a.scenario) && globToRegExp(a.scenario).test(id)),
    ) ?? null
  );
}

export interface AnnouncedFrom {
  repo: string;
  announce: string | null;
  announceFrom?: 'changesets' | null;
  said: readonly string[];
}

export const SAID_ON_THE_COMMAND_LINE = 'Said on the command line.';

export function announcedBy(
  m: Manifest,
  o: AnnouncedFrom,
  sides: () => { base: Tree; head: Tree },
): Announced[] {
  const announced: Announced[] = [];
  const kept = path.join(stateDir(m.dir), 'announce.yaml');
  const file = o.announce ?? (existsSync(kept) ? kept : null);
  if (file)
    announced.push(...readAnnouncement(path.resolve(o.repo, file)).map((a) => ({ ...a, from: file })));
  if (o.announceFrom === 'changesets') {
    const { base, head } = sides();
    announced.push(
      ...announcedByChangesets(base, head).map((a) => ({ scenario: a.scenario, why: a.why, from: a.file })),
    );
  }
  for (const id of o.said) announced.push({ scenario: id, why: SAID_ON_THE_COMMAND_LINE, from: '--said' });
  return announced;
}
