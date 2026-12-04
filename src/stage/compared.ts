import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Compared, Comparison } from '../compare/index.ts';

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

export const ofThisHeadAndBase = (c: Comparison, head: string, baseRef: string): boolean =>
  path.resolve(c.head.checkout.path) === path.resolve(head) && c.base.checkout.ref === baseRef;

export function lastCompared(compareDir: string, head: string, baseRef: string): LastCompared {
  const readIfOfThisHeadAndBase = (file: string): Comparison | null => {
    try {
      const c = JSON.parse(readFileSync(file, 'utf8')) as Comparison;
      return ofThisHeadAndBase(c, head, baseRef) ? c : null;
    } catch {
      return null;
    }
  };
  let whole: WholeComparison = { at: -2, comparison: null, byId: new Map() };
  let partial: PartialComparison = { at: -2, comparison: null };
  const eachOnItsOwn = new Map<string, { at: number; entry: Compared }>();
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
      for (const e of comparison?.scenarios ?? [])
        eachOnItsOwn.set(e.scenario.id, { at: partialAt, entry: e });
    }
    return { whole, partial };
  };
  return {
    reread: rereadWhenChanged,
    latest() {
      const r = rereadWhenChanged();
      return r.whole.comparison ?? r.partial.comparison;
    },
    newerEntryOf(id) {
      const r = rereadWhenChanged();
      const own = eachOnItsOwn.get(id);
      return own && own.at > r.whole.at ? own.entry : (r.whole.byId.get(id) ?? null);
    },
    someComparedOnItsOwnSince: (at) => [...eachOnItsOwn.values()].some((e) => e.at > at),
  };
}
