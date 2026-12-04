import type { Assert, Query } from './hurl.ts';
import { HURL_WORDS } from './words.ts';

export interface Answer {
  status: number;
  headers: Record<string, string>;
  text: string;
  json: unknown;
  ms: number;
}

export interface Found {
  found: boolean;
  value: unknown;
  error?: string;
}

type Node = unknown;

const isObject = (x: Node): x is Record<string, unknown> => typeof x === 'object' && x !== null;

function filtered(nodes: Node[], inner: string): Node[] {
  const f =
    /^\?\(@\.([A-Za-z_][A-Za-z0-9_]*)\s*(==|!=)\s*('([^']*)'|"([^"]*)"|-?\d+(?:\.\d+)?|true|false|null)\)$/.exec(
      inner,
    );
  if (!f) throw new Error(`unsupported filter ${inner}`);
  const want: unknown = f[4] ?? f[5] ?? JSON.parse(f[3]!);
  return nodes.flatMap((x) =>
    (Array.isArray(x) ? x : []).filter((y) => isObject(y) && (f[2] === '==') === (y[f[1]!] === want)),
  );
}

export function jsonpath(doc: unknown, path: string): Found {
  if (!path.startsWith('$')) throw new Error(`a JSON path starts with $: ${path}`);
  let nodes: Node[] = [doc];
  let definite = true;
  let i = 1;
  while (i < path.length) {
    if (path.startsWith('..', i)) throw new Error(`unsupported JSON path ${path}`);
    if (path[i] === '.') {
      const m = /^\.([A-Za-z_$][A-Za-z0-9_$-]*|\*)/.exec(path.slice(i));
      if (!m) throw new Error(`bad JSON path ${path}`);
      i += m[0].length;
      if (m[1] === '*') {
        definite = false;
        nodes = nodes.flatMap((x) => (isObject(x) ? Object.values(x) : []));
      } else {
        const key = m[1]!;
        nodes = nodes.flatMap((x) => (isObject(x) && key in x ? [x[key]] : []));
      }
      continue;
    }
    if (path[i] === '[') {
      const end = path.indexOf(']', i);
      if (end < 0) throw new Error(`bad JSON path ${path}`);
      const inner = path.slice(i + 1, end).trim();
      i = end + 1;
      if (inner === '*') {
        definite = false;
        nodes = nodes.flatMap((x) => (Array.isArray(x) ? x : isObject(x) ? Object.values(x) : []));
      } else if (/^-?\d+$/.test(inner)) {
        const k = Number(inner);
        nodes = nodes.flatMap((x) => (Array.isArray(x) && x.at(k) !== undefined ? [x.at(k)] : []));
      } else if (/^'.*'$|^".*"$/.test(inner)) {
        const k = inner.slice(1, -1);
        nodes = nodes.flatMap((x) => (isObject(x) && k in x ? [x[k]] : []));
      } else if (inner.startsWith('?(')) {
        definite = false;
        nodes = filtered(nodes, inner);
      } else throw new Error(`unsupported JSON path part [${inner}]`);
      continue;
    }
    throw new Error(`bad JSON path ${path}`);
  }
  if (definite) return nodes.length ? { found: true, value: nodes[0] } : { found: false, value: undefined };
  return { found: true, value: nodes };
}

export function evaluate(query: Query, answer: Answer): Found {
  let found = true;
  let value: unknown;
  switch (query.kind) {
    case 'status':
      value = answer.status;
      break;
    case 'duration':
      value = answer.ms;
      break;
    case 'header':
      value = answer.headers[(query.arg ?? '').toLowerCase()];
      found = value !== undefined;
      break;
    case 'body':
      value = answer.text;
      break;
    case 'jsonpath':
      if (answer.json === undefined) return { found: false, value: undefined, error: HURL_WORDS.notJson };
      ({ found, value } = jsonpath(answer.json, query.arg ?? '$'));
      break;
  }
  if (query.count) {
    if (!Array.isArray(value)) return { found: false, value, error: HURL_WORDS.count };
    value = value.length;
  }
  return { found, value };
}

const VARIABLE = /\{\{\s*([A-Za-z_][A-Za-z0-9_-]*)\s*\}\}/g;

export class NoValue extends Error {
  override name = 'NoValue';
  readonly variable: string;
  constructor(variable: string) {
    super(HURL_WORDS.noValue(variable));
    this.variable = variable;
  }
}

export function substitute(text: string, vars: Readonly<Record<string, unknown>>): string {
  return text.replace(VARIABLE, (_all, name: string) => {
    if (!(name in vars) || vars[name] === undefined) throw new NoValue(name);
    const v = vars[name];
    return typeof v === 'string' ? v : JSON.stringify(v);
  });
}

export const variablesIn = (text: string): string[] => [...text.matchAll(VARIABLE)].map((m) => m[1]!);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

export interface Checked {
  ok: boolean;
  expected: string | null;
  got: string;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

function wanted(assert: Assert, vars: Readonly<Record<string, unknown>>): unknown {
  const v = assert.value;
  if (v === null) return null;
  if ('string' in v) {
    const whole = /^\{\{\s*([A-Za-z_][A-Za-z0-9_-]*)\s*\}\}$/.exec(v.string);
    if (whole) {
      const name = whole[1]!;
      if (!(name in vars)) throw new NoValue(whole[1]!);
      return vars[whole[1]!];
    }
    return substitute(v.string, vars);
  }
  if ('regex' in v) return new RegExp(v.regex);
  return v.literal;
}

function holds(predicate: Assert['predicate'], found: boolean, v: unknown, want: unknown): boolean {
  const n = (x: unknown) => (typeof x === 'number' ? x : NaN);
  switch (predicate) {
    case 'exists':
      return found && v !== undefined;
    case '==':
      return found && same(v, want);
    case '!=':
      return !(found && same(v, want));
    case '>':
      return found && n(v) > n(want);
    case '>=':
      return found && n(v) >= n(want);
    case '<':
      return found && n(v) < n(want);
    case '<=':
      return found && n(v) <= n(want);
    case 'contains':
      return typeof v === 'string' && typeof want === 'string' && v.includes(want);
    case 'includes':
      return Array.isArray(v) && v.some((x) => same(x, want));
    case 'startsWith':
      return typeof v === 'string' && typeof want === 'string' && v.startsWith(want);
    case 'endsWith':
      return typeof v === 'string' && typeof want === 'string' && v.endsWith(want);
    case 'matches':
      return typeof v === 'string' && want instanceof RegExp && want.test(v);
    case 'isString':
      return typeof v === 'string';
    case 'isInteger':
      return Number.isInteger(v);
    case 'isBoolean':
      return typeof v === 'boolean';
    case 'isCollection':
      return Array.isArray(v) || isObject(v);
    case 'isEmpty':
      return (Array.isArray(v) || typeof v === 'string') && v.length === 0;
    case 'isUuid':
      return typeof v === 'string' && UUID.test(v);
    case 'isIsoDate':
      return typeof v === 'string' && ISO.test(v);
  }
}

export const shown = (v: unknown): string =>
  v instanceof RegExp ? String(v) : v === undefined ? HURL_WORDS.nothing : JSON.stringify(v);

export function check(assert: Assert, answer: Answer, vars: Readonly<Record<string, unknown>>): Checked {
  const got = evaluate(assert.query, answer);
  const want = wanted(assert, vars);
  const ok = holds(assert.predicate, got.found, got.value, want) !== assert.not;
  const expected = assert.value === null ? null : shown(want);
  if (got.error) return { ok: false, expected, got: got.error };
  return { ok, expected, got: got.found ? shown(got.value) : HURL_WORDS.nothing };
}
