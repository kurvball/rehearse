import path from 'node:path';
import { readYaml } from '../manifest/index.ts';
import { escapeGlob } from '../scenarios/index.ts';
import { validate, type SchemaName } from '../schema.ts';
import { joined, readText, type Repository } from './repository.ts';

function commonDir(files: readonly string[]): string {
  let common: string[] | null = null;
  for (const file of files) {
    const parts = path.posix
      .dirname(file)
      .split('/')
      .filter((p) => p !== '.');
    if (common === null) common = parts;
    else {
      let i = 0;
      while (i < common.length && common[i] === parts[i]) i += 1;
      common = common.slice(0, i);
    }
  }
  return (common ?? []).join('/');
}

export const either = (values: readonly string[]): string => {
  const unique = [...new Set(values)].sort();
  return unique.length === 1 ? unique[0]! : `{${unique.join(',')}}`;
};

export const globOf = (files: readonly string[], name: string): string =>
  joined(escapeGlob(commonDir(files)), '**', name);

export const extensionsOf = (files: readonly string[], re: RegExp): string[] =>
  files.map((f) => re.exec(f)?.[1] ?? '').filter(Boolean);

export const and = (items: readonly string[]): string =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

export function unreadable(
  repo: Repository,
  files: readonly string[],
  schema: SchemaName,
): { file: string; says: string } | null {
  for (const file of files) {
    try {
      const invalid = validate(schema, readYaml(readText(path.join(repo.root, file)) ?? '', file).value);
      if (invalid.length) return { file, says: invalid[0]!.says };
    } catch (error) {
      return { file, says: (error as Error).message.split('\n')[0] ?? '' };
    }
  }
  return null;
}
