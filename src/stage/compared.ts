import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Compared, Comparison } from '../compare/index.ts';
import { locate } from '../git/index.ts';

export interface WholeComparison {
  at: number;
  comparison: Comparison | null;
  byId: Map<string, Compared>;
}

export interface PartialComparison {
  at: number;
  comparison: Comparison | null;
}

export interface LastCompared {
  reread(): { whole: WholeComparison; partial: PartialComparison };
  latest(): Comparison | null;
  newerOf(id: string): { entry: Compared; comparison: Comparison } | null;
  newerEntryOf(id: string): Compared | null;
  someComparedOnItsOwnSince(at: number): boolean;
}

const modifiedAt = (file: string): number => {
  try {
    return statSync(file).mtimeMs;
  } catch {
    return -1;
  }
};

export interface BaseAsked {
  ref: string;
  folder: string | null;
}

export function baseAsked(repo: string, ref: string, cwd: string): BaseAsked {
  try {
    const found = locate(repo, ref, cwd);
    return { ref, folder: 'folder' in found ? found.folder : null };
  } catch {
    return { ref, folder: null };
  }
}

export const ofThisHeadAndBase = (c: Comparison, head: string, base: BaseAsked): boolean =>
  path.resolve(c.head.checkout.path) === path.resolve(head) &&
  (base.folder === null
    ? c.base.checkout.ref === base.ref
    : c.base.checkout.ref === null && path.resolve(c.base.checkout.path) === path.resolve(base.folder));

export function lastCompared(compareDir: string, head: string, base: BaseAsked): LastCompared {
  const readIfOfThisHeadAndBase = (file: string): Comparison | null => {
    try {
      const c = JSON.parse(readFileSync(file, 'utf8')) as Comparison;
      return ofThisHeadAndBase(c, head, base) ? c : null;
    } catch {
      return null;
    }
  };
  let whole: WholeComparison = { at: -2, comparison: null, byId: new Map() };
  let partial: PartialComparison = { at: -2, comparison: null };
  const eachOnItsOwn = new Map<string, { at: number; entry: Compared; comparison: Comparison }>();
  const rereadWhenChanged = () => {
    const wholeAt = modifiedAt(path.join(compareDir, 'latest.json'));
    if (wholeAt !== whole.at) {
      const comparison = readIfOfThisHeadAndBase(path.join(compareDir, 'latest.json'));
      whole = {
        at: wholeAt,
        comparison,
        byId: new Map(comparison?.scenarios.map((e) => [e.scenario.id, e]) ?? []),
      };
    }
    const partialAt = modifiedAt(path.join(compareDir, 'latest-partial.json'));
    if (partialAt !== partial.at) {
      const comparison = readIfOfThisHeadAndBase(path.join(compareDir, 'latest-partial.json'));
      partial = { at: partialAt, comparison };
      if (comparison)
        for (const e of comparison.scenarios)
          eachOnItsOwn.set(e.scenario.id, { at: partialAt, entry: e, comparison });
    }
    return { whole, partial };
  };
  const newerOf = (id: string): { entry: Compared; comparison: Comparison } | null => {
    const r = rereadWhenChanged();
    const own = eachOnItsOwn.get(id);
    if (own && own.at > r.whole.at) return { entry: own.entry, comparison: own.comparison };
    const entry = r.whole.byId.get(id);
    return entry && r.whole.comparison ? { entry, comparison: r.whole.comparison } : null;
  };
  return {
    reread: rereadWhenChanged,
    latest() {
      const r = rereadWhenChanged();
      return r.whole.comparison ?? r.partial.comparison;
    },
    newerOf,
    newerEntryOf: (id) => newerOf(id)?.entry ?? null,
    someComparedOnItsOwnSince: (at) => [...eachOnItsOwn.values()].some((e) => e.at > at),
  };
}
