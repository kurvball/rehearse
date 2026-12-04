import { NO_ONE, NOBODY, scrub } from '../../people/index.ts';
import { check, evaluate, NoValue, substitute, type Answer } from './check.ts';
import { requestOf, whoOf, type ParsedCall } from './hurl.ts';
import { HURL_WORDS } from './words.ts';

export const CALL_LIMIT_MS = 15_000;
export const BODY_LIMIT = 200_000;

export interface CallFailure {
  line: number;
  text: string;
  expected: string | null;
  got: string | null;
}

export interface CallSent {
  call: ParsedCall;
  who: string;
  request: string;
  status: number | null;
  contentType: string | null;
  body: unknown;
  ms: number;
  failures: CallFailure[];
  tries: (number | null)[];
  unreached: boolean;
}

export interface SendInput {
  variables: Record<string, string>;
  people: Record<string, string>;
  as?: string | null;
  limitMs?: number;
}

export type Fetcher = typeof fetch;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const failure = (line: number, text: string, expected: string | null, got: string | null): CallFailure => ({
  line,
  text,
  expected,
  got,
});

async function answerOf(
  call: ParsedCall,
  headers: Record<string, string>,
  vars: Record<string, unknown>,
  fetcher: Fetcher,
  limitMs: number,
): Promise<Answer> {
  const url = new URL(substitute(call.url, vars));
  for (const [k, v] of call.query) url.searchParams.append(k, substitute(v, vars));
  const body = call.body === null ? undefined : substitute(call.body, vars);
  if (body !== undefined && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-type'))
    headers['content-type'] = /^[[{]/.test(body.trim()) ? 'application/json' : 'text/plain';
  const begun = performance.now();
  const r = await fetcher(url.href, {
    method: call.method,
    headers,
    ...(body !== undefined && { body }),
    redirect: 'manual',
    signal: AbortSignal.timeout(limitMs),
  });
  const text = await r.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return {
    status: r.status,
    headers: Object.fromEntries(r.headers.entries()),
    text,
    json,
    ms: Math.round(performance.now() - begun),
  };
}

function headersOf(call: ParsedCall, as: string | null): [string, string][] {
  if (as === null) return call.headers;
  const rest = call.headers.filter(([k]) => k.toLowerCase() !== 'authorization');
  return as === NOBODY ? rest : [...rest, ['Authorization', `Bearer {{${as}}}`]];
}

async function sendOne(
  call: ParsedCall,
  vars: Record<string, unknown>,
  input: SendInput,
  as: string | null,
  fetcher: Fetcher,
): Promise<CallSent> {
  const who = as ?? whoOf(call);
  const sent: CallSent = {
    call,
    who,
    request: requestOf(call),
    status: null,
    contentType: null,
    body: null,
    ms: 0,
    failures: [],
    tries: [],
    unreached: false,
  };
  if (who !== NOBODY && who !== NO_ONE && !(who in input.people) && !(who in input.variables)) {
    sent.failures.push(
      failure(call.line, sent.request, null, HURL_WORDS.noOne(who, Object.keys(input.people))),
    );
    sent.unreached = true;
    return sent;
  }
  const tries = 1 + call.options.retry;
  for (let t = 0; t < tries; t++) {
    if (t) await wait(call.options.interval);
    sent.failures = [];
    let answer: Answer;
    try {
      const headers = Object.fromEntries(headersOf(call, as).map(([k, v]) => [k, substitute(v, vars)]));
      answer = await answerOf(call, headers, vars, fetcher, input.limitMs ?? CALL_LIMIT_MS);
    } catch (error) {
      const said =
        error instanceof NoValue
          ? error.message
          : HURL_WORDS.unreached(error instanceof Error ? error.message : '');
      sent.failures.push(failure(call.line, sent.request, null, said));
      sent.tries.push(null);
      sent.unreached = true;
      if (error instanceof NoValue) break;
      continue;
    }
    sent.unreached = false;
    sent.status = answer.status;
    sent.contentType = answer.headers['content-type']?.split(';')[0]?.trim() ?? null;
    sent.ms = answer.ms;
    sent.tries.push(answer.status);
    sent.body = answer.json !== undefined ? answer.json : answer.text.slice(0, BODY_LIMIT);
    const want = call.status;
    if (want && want.want !== '*' && want.want !== answer.status)
      sent.failures.push(failure(want.line, `HTTP ${want.want}`, String(want.want), String(answer.status)));
    for (const a of call.asserts) {
      try {
        const c = check(a, answer, vars);
        if (!c.ok) sent.failures.push(failure(a.line, a.text, c.expected, c.got));
      } catch (error) {
        sent.failures.push(
          failure(a.line, a.text, null, error instanceof Error ? error.message : String(error)),
        );
      }
    }
    if (sent.failures.length) continue;
    for (const c of call.captures) {
      const got = evaluate(c.query, answer);
      if (got.found && got.value !== undefined) vars[c.name] = got.value;
      else
        sent.failures.push(
          failure(c.line, HURL_WORDS.noCapture(c.name), HURL_WORDS.aValue, HURL_WORDS.nothing),
        );
    }
    break;
  }
  sent.failures = sent.failures.map((f) => ({
    ...f,
    got: f.got === null ? null : scrub(f.got, input.people),
    expected: f.expected === null ? null : scrub(f.expected, input.people),
  }));
  if (sent.tries.length < 2) sent.tries = [];
  return sent;
}

export async function sendFile(
  calls: readonly ParsedCall[],
  input: SendInput,
  only: ReadonlySet<string> | null = null,
  fetcher: Fetcher = fetch,
): Promise<{ sent: CallSent[]; before: Map<string, number> }> {
  const vars: Record<string, unknown> = { ...input.variables, ...input.people };
  const lastAsked = only
    ? Math.max(-1, ...calls.map((c, i) => (only.has(c.name) ? i : -1)))
    : calls.length - 1;
  const out: CallSent[] = [];
  const before = new Map<string, number>();
  let ran = 0;
  for (const [i, call] of calls.entries()) {
    const asked = !only || only.has(call.name);
    if (!asked && i > lastAsked) continue;
    const sent = await sendOne(call, vars, input, asked ? (input.as ?? null) : null, fetcher);
    if (!asked) {
      ran += 1;
      continue;
    }
    if (only && ran) before.set(call.name, ran);
    out.push(sent);
  }
  return { sent: out, before };
}
