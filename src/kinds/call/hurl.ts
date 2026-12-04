import { NO_ONE, NOBODY } from '../../people/index.ts';
import { HURL_WORDS } from './words.ts';

export type QueryKind = 'status' | 'header' | 'body' | 'duration' | 'jsonpath';

export interface Query {
  kind: QueryKind;
  arg: string | null;
  count: boolean;
}

export type Value = { string: string } | { regex: string } | { literal: number | boolean | null };

export const PREDICATES = [
  '==',
  '!=',
  '>=',
  '<=',
  '>',
  '<',
  'contains',
  'includes',
  'startsWith',
  'endsWith',
  'matches',
  'exists',
  'isString',
  'isInteger',
  'isBoolean',
  'isCollection',
  'isEmpty',
  'isUuid',
  'isIsoDate',
] as const;
export type Predicate = (typeof PREDICATES)[number];

const UNARY: ReadonlySet<Predicate> = new Set([
  'exists',
  'isString',
  'isInteger',
  'isBoolean',
  'isCollection',
  'isEmpty',
  'isUuid',
  'isIsoDate',
]);

export interface Assert {
  line: number;
  text: string;
  query: Query;
  not: boolean;
  predicate: Predicate;
  value: Value | null;
}

export interface Capture {
  line: number;
  name: string;
  query: Query;
}

export interface ParsedCall {
  file: string;
  line: number;
  first: number;
  last: number;
  name: string;
  method: string;
  url: string;
  headers: [string, string][];
  query: [string, string][];
  options: { retry: number; interval: number };
  body: string | null;
  status: { line: number; want: number | '*' } | null;
  captures: Capture[];
  asserts: Assert[];
  lines: string[];
}

export class Refusal extends Error {
  override name = 'Refusal';
  readonly line: number;
  readonly says: string;
  constructor(line: number, says: string) {
    super(says);
    this.line = line;
    this.says = says;
  }
}

const METHOD = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\S+)\s*$/;
const SECTION = /^\[([A-Za-z]+)\]\s*$/;
const RESPONSE = /^HTTP(?:\/[\d.]+)?\s+(\d{3}|\*)\s*$/;
const HEADER = /^([A-Za-z0-9!#$%&'*+.^_`|~-]+)\s*:\s*(.*)$/;
const NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const VARIABLE = /\{\{\s*([A-Za-z_][A-Za-z0-9_-]*)\s*\}\}/;
const REQUEST_SECTIONS = new Set(['query', 'querystringparams', 'options']);
const RESPONSE_SECTIONS = new Set(['captures', 'asserts']);
const OPTIONS = new Set(['retry', 'retry-interval']);
const QUERIES: readonly QueryKind[] = ['status', 'header', 'body', 'duration', 'jsonpath'];
const BODIES: readonly [RegExp, string][] = [
  [/^file,/, 'file'],
  [/^base64,/, 'base64'],
  [/^hex,/, 'hex'],
  [/^</, 'XML'],
  [/^`[^`]/, 'one-line string'],
];

type Mode = 'headers' | 'query' | 'options' | 'body' | 'fenced' | 'response' | 'captures' | 'asserts';

function readString(src: string, from: number, line: number): [string, number] {
  let out = '';
  for (let i = from + 1; i < src.length; i++) {
    if (src[i] === '\\') out += src[++i] ?? '';
    else if (src[i] === '"') return [out, i + 1];
    else out += src[i];
  }
  throw new Refusal(line, HURL_WORDS.unclosed);
}

function parseQuery(src: string, line: number): { query: Query; rest: string } {
  let rest = src.trim();
  const word = /^[A-Za-z]+/.exec(rest)?.[0] ?? '';
  if (!(QUERIES as readonly string[]).includes(word)) throw new Refusal(line, HURL_WORDS.query(src.trim()));
  const kind = word as QueryKind;
  rest = rest.slice(word.length).trim();
  let arg: string | null = null;
  if (kind === 'header' || kind === 'jsonpath') {
    if (!rest.startsWith('"')) throw new Refusal(line, HURL_WORDS.query(src.trim()));
    const [read, end] = readString(rest, 0, line);
    arg = read;
    rest = rest.slice(end).trim();
  }
  let count = false;
  for (;;) {
    const filter =
      /^(count|nth|regex|split|replace|toInt|toFloat|toDate|format|decode|urlDecode|urlEncode|htmlEscape|htmlUnescape|base64Decode|base64Encode|daysAfterNow|daysBeforeNow|jsonpath|xpath|toString|location)\b/.exec(
        rest,
      )?.[1];
    if (!filter) break;
    if (filter !== 'count') throw new Refusal(line, HURL_WORDS.filter(filter));
    count = true;
    rest = rest.slice(filter.length).trim();
  }
  return { query: { kind, arg, count }, rest };
}

function parseValue(src: string, line: number): Value {
  const t = src.trim();
  if (t.startsWith('"')) {
    const [read, end] = readString(t, 0, line);
    if (t.slice(end).trim()) throw new Refusal(line, HURL_WORDS.value(t));
    return { string: read };
  }
  if (t.startsWith('/') && t.lastIndexOf('/') > 0) return { regex: t.slice(1, t.lastIndexOf('/')) };
  if (t === 'true' || t === 'false') return { literal: t === 'true' };
  if (t === 'null') return { literal: null };
  if (/^-?\d+(\.\d+)?$/.test(t)) return { literal: Number(t) };
  if (/^\{\{\s*[A-Za-z_][A-Za-z0-9_-]*\s*\}\}$/.test(t)) return { string: t };
  throw new Refusal(line, HURL_WORDS.value(t));
}

function parseAssert(src: string, line: number): Assert {
  const { query, rest } = parseQuery(src, line);
  let r = rest;
  let not = false;
  if (/^not\s/.test(r)) {
    not = true;
    r = r.slice(3).trim();
  }
  const predicate = [...PREDICATES]
    .sort((a, b) => b.length - a.length)
    .find((p) => r.startsWith(p) && (/^\W/.test(p) || !/^\w/.test(r.slice(p.length))));
  if (!predicate) throw new Refusal(line, HURL_WORDS.predicate(src.trim()));
  r = r.slice(predicate.length).trim();
  if (UNARY.has(predicate)) {
    if (r) throw new Refusal(line, HURL_WORDS.predicate(src.trim()));
    return { line, text: src.trim(), query, not, predicate, value: null };
  }
  return { line, text: src.trim(), query, not, predicate, value: parseValue(r, line) };
}

const msOf = (v: string, line: number): number => {
  const m = /^(\d+)\s*(ms|s)?$/.exec(v.trim());
  if (!m) throw new Refusal(line, HURL_WORDS.value(v.trim()));
  return Number(m[1]) * (m[2] === 's' ? 1000 : 1);
};

interface Draft {
  call: ParsedCall;
  bodyLines: string[];
}

export interface Parsed {
  calls: ParsedCall[];
}

export function parseHurl(text: string, file: string): Parsed {
  const lines = text.split(/\r?\n/);
  const calls: ParsedCall[] = [];
  const named = new Map<string, number>();
  let comment: { n: number; text: string } | null = null;
  let draft: Draft | null = null;
  let mode: Mode = 'headers';

  const close = () => {
    if (!draft) return;
    const { call, bodyLines } = draft;
    if (mode === 'fenced') throw new Refusal(call.line, HURL_WORDS.unclosed);
    const body = bodyLines.join('\n').trim();
    if (body) call.body = body;
    while (call.lines.length > 1 && /^\s*(#.*)?$/.test(call.lines.at(-1)!)) call.lines.pop();
    call.last = call.first + call.lines.length - 1;
    calls.push(call);
    draft = null;
  };

  lines.forEach((raw, i) => {
    const line = raw.replace(/\s+$/, '');
    const n = i + 1;
    const trimmed = line.trim();
    const method = mode === 'fenced' ? null : METHOD.exec(line);
    if (method) {
      close();
      const name = comment && comment.n === n - 1 ? comment.text : `${method[1]} ${method[2]}`;
      const twice = named.get(name);
      if (twice !== undefined) throw new Refusal(n, HURL_WORDS.twice(name, twice));
      named.set(name, n);
      const first = comment && comment.n === n - 1 ? n - 1 : n;
      draft = {
        call: {
          file,
          line: n,
          first,
          last: n,
          name,
          method: method[1]!,
          url: method[2]!,
          headers: [],
          query: [],
          options: { retry: 0, interval: 1000 },
          body: null,
          status: null,
          captures: [],
          asserts: [],
          lines: first < n ? [lines[first - 1]!.trimEnd(), line] : [line],
        },
        bodyLines: [],
      };
      comment = null;
      mode = 'headers';
      return;
    }
    if (mode !== 'fenced' && trimmed.startsWith('#')) {
      const said = trimmed.replace(/^#\s?/, '').trim();
      comment = said ? { n, text: said } : null;
      draft?.call.lines.push(line);
      return;
    }
    if (!draft) {
      if (trimmed) throw new Refusal(n, HURL_WORDS.line);
      comment = null;
      return;
    }
    const d: Draft = draft;
    d.call.lines.push(line);
    if (mode === 'fenced') {
      if (trimmed === '```') mode = 'body';
      else d.bodyLines.push(raw);
      return;
    }
    if (!trimmed) {
      comment = null;
      if (mode === 'body') d.bodyLines.push('');
      return;
    }
    const response = RESPONSE.exec(trimmed);
    if (response && (mode === 'headers' || mode === 'body' || mode === 'query' || mode === 'options')) {
      d.call.status = { line: n, want: response[1] === '*' ? '*' : Number(response[1]) };
      mode = 'response';
      return;
    }
    const section = SECTION.exec(trimmed);
    if (section) {
      const which = section[1]!.toLowerCase();
      const responding = mode === 'response' || mode === 'captures' || mode === 'asserts';
      const allowed = responding ? RESPONSE_SECTIONS : REQUEST_SECTIONS;
      if (!allowed.has(which)) throw new Refusal(n, HURL_WORDS.section(section[1]!));
      mode = which === 'querystringparams' ? 'query' : (which as Mode);
      return;
    }
    switch (mode) {
      case 'captures': {
        const c = /^([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.+)$/.exec(trimmed);
        if (!c) throw new Refusal(n, HURL_WORDS.capture);
        const { query, rest } = parseQuery(c[2]!, n);
        if (rest) throw new Refusal(n, HURL_WORDS.query(c[2]!));
        d.call.captures.push({ line: n, name: c[1]!, query });
        return;
      }
      case 'asserts':
        d.call.asserts.push(parseAssert(trimmed, n));
        return;
      case 'response': {
        const h = HEADER.exec(trimmed);
        if (!h) throw new Refusal(n, HURL_WORDS.line);
        d.call.asserts.push({
          line: n,
          text: trimmed,
          query: { kind: 'header', arg: h[1]!, count: false },
          not: false,
          predicate: '==',
          value: { string: h[2]!.trim() },
        });
        return;
      }
      case 'options':
      case 'query': {
        const h = HEADER.exec(trimmed);
        if (!h) throw new Refusal(n, HURL_WORDS.keyValue);
        if (mode === 'query') {
          d.call.query.push([h[1]!, h[2]!]);
          return;
        }
        const option = h[1]!.toLowerCase();
        if (!OPTIONS.has(option)) throw new Refusal(n, HURL_WORDS.option(h[1]!));
        if (option === 'retry') d.call.options.retry = Math.max(0, Math.min(60, Number(h[2]) || 0));
        else d.call.options.interval = msOf(h[2]!, n);
        return;
      }
      case 'headers': {
        const h = HEADER.exec(line);
        if (h && !line.startsWith('{') && !line.startsWith('[')) {
          d.call.headers.push([h[1]!, h[2]!]);
          return;
        }
        mode = 'body';
        break;
      }
      default:
        break;
    }
    if (trimmed.startsWith('```')) {
      if (trimmed !== '```' && !/^```[a-z]*$/.test(trimmed))
        throw new Refusal(n, HURL_WORDS.body('one-line'));
      mode = 'fenced';
      return;
    }
    const kind = BODIES.find(([test]) => test.test(trimmed));
    if (kind && !d.bodyLines.length) throw new Refusal(n, HURL_WORDS.body(kind[1]));
    d.bodyLines.push(raw);
  });
  close();
  return { calls };
}

export function whoOf(call: Pick<ParsedCall, 'headers'>): string {
  const auth = call.headers.find(([k]) => k.toLowerCase() === 'authorization');
  if (!auth) return NOBODY;
  const named = VARIABLE.exec(auth[1]);
  return named ? named[1]! : NO_ONE;
}

export const pathOf = (url: string): string => url.replace(/^\{\{\s*api\s*\}\}/, '') || '/';

export function requestOf(call: Pick<ParsedCall, 'method' | 'url' | 'query'>): string {
  const query = call.query.map(([k, v]) => `${k}=${v}`).join('&');
  return `${call.method} ${pathOf(call.url)}${query ? `?${query}` : ''}`;
}

export const isVariableName = (v: string): boolean => NAME.test(v);
