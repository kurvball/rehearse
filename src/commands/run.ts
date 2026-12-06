import type { Command } from './command.ts';
import { runnerOf } from '../kinds/index.ts';
import { checkoutOf, manifestOf, parallelOf, said } from './command.ts';
import { many, one } from '../args.ts';
import { RehearseError, usage } from '../errors.ts';
import { readScenarios, refOf } from '../scenarios/index.ts';
import { copiesFor, refsOf } from '../repositories/index.ts';
import { runSide, keep, withCopies, type Observation } from '../run/index.ts';
import { infoOf, checkoutFor } from '../git/index.ts';
import { VERSION } from '../version.ts';

export function observationText(o: Observation): string {
  const head = `${o.ok ? '✓' : '✗'} ${o.scenario.name}  (${o.scenario.id})`;
  const where = `  on ${o.checkout.path}${o.checkout.commit ? ` at ${o.checkout.commit.slice(0, 12)}${o.checkout.dirty ? ' with changes' : ''}` : ''}${o.world ? ` · world ${o.world}` : ''}${o.person ? ` · as ${o.person}` : ''}`;
  const standins = o.standins.length
    ? `  stand-ins: ${o.standins.map((s) => `${s.name}${s.real ? ' (real)' : ` (${s.fidelity})`}`).join(', ')}`
    : '';
  const broke = o.broke ? `  broke at ${o.broke.step}: ${o.broke.says}` : '';
  const failures = o.failures.map(
    (f) =>
      `  ${f.line ? `line ${f.line}: ` : f.step ? `step ${f.step}: ` : ''}${f.text}${f.expected !== null || f.got !== null ? `\n    expected ${f.expected ?? '—'}, got ${f.got ?? '—'}` : ''}`,
  );
  const observed = o.observed as Record<string, unknown> | null;
  const summary =
    observed?.kind === 'call'
      ? `  ${String(observed.request)} as ${String(observed.who)} → ${String(observed.status)}`
      : observed?.kind === 'file'
        ? `  exit ${String(observed.exit)} · ${((observed.outputs as { file: string; layout: string; rows?: unknown[] }[]) ?? []).map((x) => `${x.file} (${x.layout}${x.rows ? `, ${x.rows.length} rows` : ''})`).join(', ')}`
        : '';
  return [head, where, summary, standins, broke, ...failures].filter(Boolean).join('\n');
}

export const run: Command = {
  name: 'run',
  summary: 'Runs one scenario on a checkout and prints what it observed.',
  usage:
    'rehearse run <scenario> [--on <checkout|ref>] [--repository <name=ref|folder>]… [--world <name>] [--as <person>] [--real <stand-in>]… [--keep] [--parallel <n>] [--json]',
  spec: { valued: ['on', 'repository', 'world', 'as', 'real', 'parallel'], bare: ['keep'] },
  async run(args, ctx) {
    const id = args.positional[0];
    if (!id) throw usage('Name the scenario to run: rehearse list shows their ids.');
    const parallel = parallelOf(args);
    const m = manifestOf(ctx);
    const repo = checkoutOf(m, null, ctx.cwd);
    const on = one(args, 'on');
    const target = on ? await checkoutFor(m, repo, on, ctx.progress, [], ctx.cwd) : { path: repo, ref: null };
    const repositories = refsOf(many(args, 'repository'), 'repository');
    const read = await readScenarios(m, target.path);
    const s =
      read.scenarios.find((x) => x.id === id) ??
      read.scenarios.find((x) => x.id.endsWith(id) || x.name === id);
    if (!s) {
      const refused = read.refused.find((r) => id.startsWith(r.file));
      throw new RehearseError(
        'no_scenario',
        refused
          ? `${refused.file}${refused.line ? `:${refused.line}` : ''}: ${refused.says}`
          : `There is no scenario “${id}” in ${target.path}. rehearse list shows them.`,
      );
    }
    const copies = await copiesFor(m, repositories, target.path, ctx.progress, ctx.cwd);
    const side = await runSide(m, target.path, [s], {
      world: one(args, 'world'),
      as: one(args, 'as'),
      real: new Set(many(args, 'real')),
      keepUp: args.flags.has('keep'),
      progress: ctx.progress,
      ref: target.ref,
      parallel,
      copies,
    });
    let o = side.observations.get(s.id);
    if (!o) {
      const why = side.broke ?? side.notRun[0] ?? { step: 'runner', says: "It wasn't run." };
      o = {
        v: 1,
        ok: false,
        scenario: refOf(s),
        checkout: withCopies(infoOf(m, target.path, target.ref), copies),
        world: one(args, 'world') ?? s.world,
        person: one(args, 'as') ?? s.person,
        standins: [],
        failures: [],
        broke: { step: why.step, says: why.says },
        observed: null,
        artifacts: [],
        ms: 0,
        at: new Date().toISOString(),
        rehearse: VERSION,
        runner: (await runnerOf(s.kind)).version,
        cacheKey: null,
        cached: false,
      };
    } else keep(m, o);
    return said(o, `${observationText(o)}\n`, o.ok ? 0 : 1);
  },
};
