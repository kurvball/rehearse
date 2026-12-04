export interface Rules {
  keys: RegExp[];
  values: RegExp[];
  keep: string[];
  unordered: boolean;
}

export const noRules = (): Rules => ({ keys: [], values: [], keep: [], unordered: false });

export interface Counts {
  ids: number;
  times: number;
  opaque: number;
  order: number;
  custom: number;
}

export const noCounts = (): Counts => ({ ids: 0, times: 0, opaque: 0, order: 0, custom: 0 });

export const ID = '‹id›';
export const TIME = '‹time›';
export const OPAQUE = '‹opaque›';
export const ASIDE = '‹set aside›';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_IN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const ULID = /^[0-9A-HJKMNP-TV-Z]{26}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;
const ISO_IN = /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?/g;
const RELATIVE_IN =
  /\b(?:(?:about|almost|over|under)\s+)?(?:\d+|an?|one|a few)\s+(?:second|minute|hour|day|week|month|year)s?\s+ago\b|\bin\s+(?:\d+|an?)\s+(?:second|minute|hour)s?\b|\bjust now\b/gi;
const ID_KEY = /(^id$|Id$|_id$|^correlation|^requestId$|^traceId$)/;
const TIME_KEY = /(At$|_at$|^at$|Time$|_time$|^timestamp$|^ts$)/;
const OPAQUE_KEY = /(cursor|token|etag|nonce)$/i;
const BASE64URL = /^[A-Za-z0-9_-]{32,}={0,2}$/;

export function looksGenerated(v: string): boolean {
  if (UUID.test(v) || ULID.test(v)) return true;
  if (v.length < 16 || /\s/.test(v)) return false;
  if (!/^[A-Za-z0-9_-]+$/.test(v)) return false;
  return /[0-9]/.test(v) && /[A-Za-z]/.test(v) && !/^[a-z]+(?:[-_][a-z]+)*$/.test(v);
}

const looksOpaque = (v: string): boolean =>
  BASE64URL.test(v) && /[A-Z]/.test(v) && /[a-z]/.test(v) && /[0-9]/.test(v);

export const fold = (at: string): string => at.replace(/\[\d+\]/g, '[*]');

const kept = (at: string, rules: Rules): boolean => rules.keep.some((k) => k === at || k === fold(at));

export function setAsideText(text: string, rules: Rules, counts: Counts): string {
  let out = text;
  for (const re of rules.values) {
    const global = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    out = out.replace(global, () => {
      counts.custom += 1;
      return ASIDE;
    });
  }
  out = out.replace(UUID_IN, () => {
    counts.ids += 1;
    return ID;
  });
  out = out.replace(ISO_IN, () => {
    counts.times += 1;
    return TIME;
  });
  out = out.replace(RELATIVE_IN, () => {
    counts.times += 1;
    return TIME;
  });
  return out;
}

function setAsideString(v: string, key: string, at: string, rules: Rules, counts: Counts): string {
  if (kept(at, rules)) return v;
  if (rules.keys.some((re) => re.test(key))) {
    counts.custom += 1;
    return ASIDE;
  }
  if (rules.values.some((re) => re.test(v))) {
    counts.custom += 1;
    return ASIDE;
  }
  if (UUID.test(v) || ULID.test(v) || (ID_KEY.test(key) && looksGenerated(v))) {
    counts.ids += 1;
    return ID;
  }
  if (ISO.test(v)) {
    counts.times += 1;
    return TIME;
  }
  if ((OPAQUE_KEY.test(key) && v.length > 0) || looksOpaque(v)) {
    counts.opaque += 1;
    return OPAQUE;
  }
  return setAsideText(v, { ...rules, values: [] }, counts);
}

const stable = (v: unknown): string => JSON.stringify(v);

export function setAsideJson(v: unknown, rules: Rules, counts: Counts, at = '$', key = ''): unknown {
  if (typeof v === 'string') return setAsideString(v, key, at, rules, counts);
  if (typeof v === 'number') {
    if (kept(at, rules)) return v;
    if (rules.keys.some((re) => re.test(key))) {
      counts.custom += 1;
      return ASIDE;
    }
    if (ID_KEY.test(key) && Number.isInteger(v)) {
      counts.ids += 1;
      return ID;
    }
    if (TIME_KEY.test(key) && Number.isInteger(v) && v > 1_000_000_000) {
      counts.times += 1;
      return TIME;
    }
    return v;
  }
  if (Array.isArray(v)) {
    const items = v.map((x, i) => setAsideJson(x, rules, counts, `${at}[${i}]`, key));
    if (!rules.unordered) return items;
    const sorted = [...items].sort((a, b) => (stable(a) < stable(b) ? -1 : stable(a) > stable(b) ? 1 : 0));
    if (sorted.some((x, i) => x !== items[i])) counts.order += 1;
    return sorted;
  }
  if (v && typeof v === 'object')
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, setAsideJson((v as Record<string, unknown>)[k], rules, counts, `${at}.${k}`, k)]),
    );
  return v;
}

export const nonZeroCounts = (c: Counts): Partial<Counts> =>
  Object.fromEntries(Object.entries(c).filter(([, n]) => n > 0)) as Partial<Counts>;

export function rulesOf(
  manifest: { keys: string[]; values: string[]; keep: string[] },
  unordered = false,
): Rules {
  return {
    keys: manifest.keys.map((r) => new RegExp(r)),
    values: manifest.values.map((r) => new RegExp(r)),
    keep: manifest.keep,
    unordered,
  };
}
