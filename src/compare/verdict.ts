export type Verdict = 'same' | 'said' | 'unsaid' | 'new' | 'fails';

export interface VerdictParts {
  onBase: boolean;
  failsOnHead: boolean;
  changed: boolean;
  said: 'announced' | 'edited' | null;
}

export function verdictOf(p: VerdictParts): Verdict {
  if (p.failsOnHead) return 'fails';
  if (!p.onBase) return 'new';
  if (!p.changed) return 'same';
  return p.said ? 'said' : 'unsaid';
}

export interface Counts {
  same: number;
  said: number;
  announced: number;
  edited: number;
  unsaid: number;
  new: number;
  fails: number;
  failsOnBoth: number;
  gone: number;
  notRun: number;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function lineOf(c: Counts): string {
  const parts = [`${c.same} as on the base`];
  if (c.new) parts.push(`${c.new} new`);
  if (c.said) {
    const how = [c.announced ? `${c.announced} announced` : '', c.edited ? `${c.edited} edited` : '']
      .filter(Boolean)
      .join(', ');
    parts.push(`${c.said} changed and said so${how ? ` (${how})` : ''}`);
  }
  if (c.unsaid) parts.push(`${c.unsaid} changed without saying so`);
  if (c.fails)
    parts.push(
      `${plural(c.fails, 'fails', 'fail')} on the head${c.failsOnBoth ? ` (${c.failsOnBoth} on the base too)` : ''}`,
    );
  if (c.gone) parts.push(`${c.gone} gone`);
  if (c.notRun) parts.push(`${c.notRun} not run`);
  return parts.join(' · ');
}
