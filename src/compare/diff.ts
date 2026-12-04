export interface Difference {
  path: string;
  base: string;
  head: string;
  count: number;
}

const CLIP = 80;

export function clip(v: unknown, n = CLIP): string {
  if (v === undefined) return '(absent)';
  const s = typeof v === 'string' ? JSON.stringify(v) : JSON.stringify(v);
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

const plain = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

function walk(a: unknown, b: unknown, at: string, out: { at: string; base: unknown; head: unknown }[]): void {
  if (JSON.stringify(a) === JSON.stringify(b)) return;
  if (plain(a) && plain(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) walk(a[k], b[k], `${at}.${k}`, out);
    return;
  }
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
    a.forEach((x, i) => walk(x, b[i], `${at}[${i}]`, out));
    return;
  }
  out.push({ at, base: a, head: b });
}

export function jsonDifferences(a: unknown, b: unknown, root = '$'): Difference[] {
  const raw: { at: string; base: unknown; head: unknown }[] = [];
  walk(a, b, root, raw);
  const grouped = new Map<string, Difference>();
  for (const d of raw) {
    const path = d.at.replace(/\[\d+\]/g, '[*]');
    const known = grouped.get(path);
    if (known) known.count += 1;
    else grouped.set(path, { path, base: clip(d.base), head: clip(d.head), count: 1 });
  }
  return [...grouped.values()];
}

export interface Hunk {
  at: number;
  removed: string[];
  added: string[];
}

const MOST_LINE_PAIRS_TO_ALIGN = 4_000_000;

function hunksLineByLineWithoutAligning(a: readonly string[], b: readonly string[]): Hunk[] {
  const hunks: Hunk[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i += 1)
    if (a[i] !== b[i])
      hunks.push({
        at: i + 1,
        removed: a[i] === undefined ? [] : [a[i]!],
        added: b[i] === undefined ? [] : [b[i]!],
      });
  return hunks;
}

export function lineHunks(a: readonly string[], b: readonly string[]): Hunk[] {
  const n = a.length;
  const m = b.length;
  if (n * m > MOST_LINE_PAIRS_TO_ALIGN) return hunksLineByLineWithoutAligning(a, b);
  const lcs: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1)
    for (let j = m - 1; j >= 0; j -= 1)
      lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
  const hunks: Hunk[] = [];
  let i = 0;
  let j = 0;
  let open: Hunk | null = null;
  const close = () => {
    if (open && (open.removed.length || open.added.length)) hunks.push(open);
    open = null;
  };
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      close();
      i += 1;
      j += 1;
    } else if (j < m && (i >= n || lcs[i]![j + 1]! >= lcs[i + 1]![j]!)) {
      open ??= { at: j + 1, removed: [], added: [] };
      open.added.push(b[j]!);
      j += 1;
    } else {
      open ??= { at: j + 1, removed: [], added: [] };
      open.removed.push(a[i]!);
      i += 1;
    }
  }
  close();
  return hunks;
}

export function textDifferences(a: string, b: string, label: string, limit = 20): Difference[] {
  if (a === b) return [];
  const hunks = lineHunks(a.split('\n'), b.split('\n'));
  const out = hunks.slice(0, limit).map((h) => ({
    path: `${label} line ${h.at}`,
    base: clip(h.removed.join('\n').trim() || '(nothing)'),
    head: clip(h.added.join('\n').trim() || '(nothing)'),
    count: Math.max(h.removed.length, h.added.length, 1),
  }));
  if (hunks.length > limit)
    out.push({
      path: `${label} (more)`,
      base: '',
      head: `${hunks.length - limit} more changes`,
      count: hunks.length - limit,
    });
  return out;
}
