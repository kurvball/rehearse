import { hashOf } from '../../manifest/index.ts';
import { variablesIn } from './check.ts';
import type { ParsedCall } from './hurl.ts';

export const own = (c: ParsedCall) => ({
  method: c.method,
  url: c.url,
  headers: c.headers,
  query: c.query,
  body: c.body,
  status: c.status?.want ?? null,
  asserts: c.asserts.map((a) => a.text),
  captures: c.captures.map((x) => [x.name, x.query]),
  options: c.options,
});

const usesOf = (c: ParsedCall): Set<string> =>
  new Set(
    variablesIn(
      [
        c.url,
        ...c.headers.map(([, v]) => v),
        ...c.query.map(([, v]) => v),
        c.body ?? '',
        ...c.asserts.map((a) => a.text),
      ].join('\n'),
    ),
  );

export function callDefinition(calls: readonly ParsedCall[], index: number): string {
  const needed = new Set<number>([index]);
  const wanted = usesOf(calls[index]!);
  for (let i = index - 1; i >= 0; i -= 1) {
    const c = calls[i]!;
    if (c.captures.some((x) => wanted.has(x.name))) {
      needed.add(i);
      for (const v of usesOf(c)) wanted.add(v);
    }
  }
  return hashOf([...needed].sort((a, b) => a - b).map((i) => own(calls[i]!)));
}
