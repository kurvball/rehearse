import { ariaLine, tidyName, type AriaLine } from './aria.ts';
import { FAILURE_WORDS } from './grammar.ts';

export interface Named {
  readonly role: string;
  readonly name: string;
  readonly raw: string;
  readonly within: string | null;
}

export const said = (role: string, name: string): string => `${role} “${name}”`;

const comparable = tidyName;

function lineOf(raw: string): AriaLine | null {
  if (!raw.trimStart().startsWith('- ')) return null;
  const line = ariaLine(raw);
  return line && line.role !== 'text' ? line : null;
}

export function namedIn(snapshot: string): Named[] {
  const named: Named[] = [];
  const open: { depth: number; says: string | null }[] = [];
  for (const raw of snapshot.split('\n')) {
    const line = lineOf(raw);
    if (!line) continue;
    while (open.length > 0 && open.at(-1)!.depth >= line.depth) open.pop();
    const within = open.toReversed().find((o) => o.says !== null)?.says ?? null;
    const name = line.name ? comparable(line.name) : null;
    if (line.name && name) named.push({ role: line.role, name, raw: line.name, within });
    open.push({ depth: line.depth, says: name ? said(line.role, name) : null });
  }
  return named;
}

export type Picked = 'one' | 'none' | 'many';

export function pickedIn(tree: string, name: string, role: string | null): Picked {
  const { found } = findNamed(namedIn(tree), name, role);
  return found;
}

export type Found =
  { found: 'one'; one: Named } | { found: 'none'; near: Named[] } | { found: 'many'; many: Named[] };

const NEAR = 5;

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length]!;
}

function closeness(wanted: string, name: string): number | null {
  const w = comparable(wanted).toLowerCase();
  const n = comparable(name).toLowerCase();
  if (w === n) return 0;
  if (n.startsWith(w) || w.startsWith(n)) return 1;
  if (n.includes(w) || w.includes(n)) return 2;
  const d = distance(w, n);
  return d <= Math.max(2, Math.floor(w.length / 4)) ? 2 + d : null;
}

const unique = (all: readonly Named[]): Named[] => {
  const seen = new Set<string>();
  return all.filter((n) => {
    const key = `${n.role}\0${n.name}\0${n.within}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

export function findNamed(all: readonly Named[], name: string, role: string | null): Found {
  const wanted = comparable(name);
  const same = all.filter((n) => comparable(n.name) === wanted);
  const matches = role ? same.filter((n) => n.role === role) : same;
  if (matches.length === 1) return { found: 'one', one: matches[0]! };
  if (matches.length > 1) return { found: 'many', many: matches };
  const near = unique(
    all
      .map((n) => ({ n, close: closeness(name, n.name), apart: Math.abs(n.name.length - wanted.length) }))
      .filter((c): c is { n: Named; close: number; apart: number } => c.close !== null)
      .sort((a, b) => a.close - b.close || a.apart - b.apart)
      .map((c) => c.n),
  );
  return { found: 'none', near: near.slice(0, NEAR) };
}

export const placed = (n: Named): string =>
  n.within ? `${said(n.role, n.name)} in ${n.within}` : said(n.role, n.name);

export const listed = (all: readonly Named[]): string => all.map((n) => `  ${placed(n)}`).join('\n');

export function notFoundWords(name: string, role: string | null, near: readonly Named[]): string {
  const asked = role ? `Nothing on screen is a ${role} named “${name}”.` : FAILURE_WORDS.not_found(name);
  return near.length > 0 ? `${asked} Close to it on screen:\n${listed(near)}` : asked;
}

export function ambiguousWords(name: string, many: readonly Named[]): string {
  const roles = new Set(many.map((n) => n.role));
  const asked =
    roles.size === 1
      ? `More than one ${many[0]!.role} is named “${name}”, so drive can’t tell them apart:`
      : FAILURE_WORDS.ambiguous(name);
  return `${asked}\n${listed(many)}`;
}

export function sameWords(one: Named, lines: readonly string[]): string {
  const distinct = [...new Set(lines)];
  if (distinct.length <= 1)
    return `The page holds ${lines.length} elements that are each ${placed(one)}, alike in all the snapshot shows, so drive can’t tell them apart.`;
  return `${lines.length} elements are ${said(one.role, one.name)}, so drive can’t tell them apart:\n${distinct.map((l) => `  ${l}`).join('\n')}`;
}
