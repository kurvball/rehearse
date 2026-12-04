import path from 'node:path';
import {
  jsonDifferences,
  noCounts,
  setAsideJson,
  setAsideText,
  textDifferences,
  type AsideCounts as Counts,
  type Difference,
  type Rules,
} from '../../compare/index.ts';
import { hashOf, type Manifest } from '../../manifest/index.ts';
import { NOBODY, NO_ONE, scrubDeep } from '../../people/index.ts';
import { registerReader, type Scenario } from '../../scenarios/index.ts';
import { broken, registerRunner, type Ran } from '../kind.ts';
import { callDefinition, own } from './definition.ts';
import { parseHurl, Refusal, whoOf, type ParsedCall } from './hurl.ts';
import { sendFile } from './send.ts';

export interface CallSpec {
  call: ParsedCall;
  calls: ParsedCall[];
}

export const callService = (m: Manifest): string | null => m.scenarios.calls.service ?? m.defaults.service;

registerReader({
  kind: 'call',
  read(f, text, ctx) {
    let calls: ParsedCall[];
    try {
      calls = parseHurl(text, f.file).calls;
    } catch (error) {
      if (error instanceof Refusal)
        throw Object.assign(new Error(error.says), { line: error.line, says: error.says });
      throw error;
    }
    const service = callService(ctx.manifest);
    return calls.map((call, i): Scenario => {
      const who = whoOf(call);
      return {
        id: `${f.file}#${call.name}`,
        kind: 'call',
        name: call.name,
        file: f.file,
        abs: f.abs,
        line: call.line,
        from: f.from,
        area: ctx.area,
        definition: callDefinition(calls, i),
        context: hashOf(calls.slice(0, i).map(own)),
        world: ctx.manifest.defaults.world,
        person: who === NOBODY || who === NO_ONE ? null : who,
        service,
        covers: f.covers,
        spec: { call, calls } satisfies CallSpec,
      };
    });
  },
});

function compareBody(a: unknown, b: unknown, rules: Rules, counts: Counts): Difference[] {
  if (typeof a === 'string' && typeof b === 'string')
    return textDifferences(setAsideText(a, rules, noCounts()), setAsideText(b, rules, counts), 'body');
  return jsonDifferences(setAsideJson(a, rules, noCounts()), setAsideJson(b, rules, counts));
}

registerRunner({
  kind: 'call',
  version: 'call/2',
  services: (s) => (s.service ? [s.service] : []),
  unordered: (_s, m) => m.scenarios.calls.unordered ?? false,
  async run(scenarios, ctx) {
    const out = new Map<string, Ran>();
    const byFile = new Map<string, Scenario[]>();
    for (const s of scenarios) byFile.set(s.abs, [...(byFile.get(s.abs) ?? []), s]);
    for (const group of byFile.values()) {
      const first = group[0]!;
      const service = first.service;
      const running = service ? ctx.running.find((r) => r.name === service) : undefined;
      if (service && !running?.url) {
        for (const s of group)
          out.set(s.id, broken('up', `The calls are sent to ${service}, which isn't up with a URL.`));
        continue;
      }
      const spec = first.spec as CallSpec;
      const variables = {
        ...ctx.variables,
        ...ctx.manifest.scenarios.calls.variables,
        ...(running?.url && { api: running.url.replace(/\/+$/, '') }),
      };
      const { sent, before } = await sendFile(
        spec.calls,
        { variables, people: ctx.tokens, as: ctx.as },
        new Set(group.map((s) => s.name)),
      );
      for (const s of group) {
        const one = sent.find((x) => x.call.name === s.name);
        if (!one) continue;
        const observed = scrubDeep(
          {
            kind: 'call',
            request: one.request,
            who: one.who,
            status: one.status,
            contentType: one.contentType,
            body: one.body,
            tries: one.tries,
            ...(before.has(s.name) && { before: before.get(s.name) }),
          },
          ctx.tokens,
        );
        out.set(s.id, {
          ok: one.failures.length === 0,
          failures: one.failures.map((f) => ({
            line: f.line,
            text: f.text,
            expected: f.expected,
            got: f.got,
          })),
          observed,
          artifacts: [],
          broke: null,
        });
      }
    }
    return out;
  },
  compare(base, head, rules, counts) {
    const diffs: Difference[] = [];
    if (base.status !== head.status)
      diffs.push({ path: 'status', base: String(base.status), head: String(head.status), count: 1 });
    if (base.contentType !== head.contentType)
      diffs.push({
        path: 'content type',
        base: String(base.contentType),
        head: String(head.contentType),
        count: 1,
      });
    diffs.push(...compareBody(base.body, head.body, rules, counts));
    return diffs;
  },
});

export const relativeTo = (root: string, file: string): string =>
  path.relative(root, file).split(path.sep).join('/');
