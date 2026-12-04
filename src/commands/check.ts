import type { Command } from './command.ts';
import { checkoutOf, columns, manifestOf, said } from './command.ts';
import { one } from '../args.ts';
import { KINDS } from '../manifest/index.ts';
import { readScenarios } from '../scenarios/index.ts';

export const check: Command = {
  name: 'check',
  summary: "Checks rehearse.yaml and reads every scenario file, saying what it can't read and where.",
  usage: 'rehearse check [--on <checkout>] [--json]',
  spec: { valued: ['on'], bare: [] },
  async run(args, ctx) {
    const m = manifestOf(ctx);
    const checkout = checkoutOf(m, one(args, 'on'), ctx.cwd);
    const read = await readScenarios(m, checkout);
    const counts = Object.fromEntries(
      KINDS.map((k) => [k, read.scenarios.filter((s) => s.kind === k).length]),
    );
    const out = {
      v: 1 as const,
      ok: read.refused.length === 0,
      manifest: m.file,
      checkout,
      base: m.base,
      services: Object.keys(m.services).length,
      people: Object.keys(m.people).length,
      worlds: Object.keys(m.worlds).length,
      standins: Object.keys(m.standins).length,
      scenarios: counts,
      refused: read.refused,
    };
    const text = [
      `${m.file} reads well.`,
      columns([
        ['base', m.base],
        ['services', String(out.services)],
        ['people', String(out.people)],
        ['worlds', String(out.worlds)],
        ['stand-ins', String(out.standins)],
        ...KINDS.map((k) => [`${k}s`, String(counts[k])] as const),
      ]),
      ...read.refused.map((r) => `✗ ${r.file}${r.line ? `:${r.line}` : ''}: ${r.says}`),
    ].join('\n');
    return said(out, `${text}\n`, out.ok ? 0 : 1);
  },
};
