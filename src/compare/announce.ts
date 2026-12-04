import { readFileSync } from 'node:fs';
import { RehearseError } from '../errors.ts';
import { readYaml } from '../manifest/index.ts';
import { globToRegExp } from '../scenarios/index.ts';
import { validate } from '../schema.ts';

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
