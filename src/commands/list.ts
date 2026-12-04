import type { Command } from './command.ts';
import { checkoutOf, manifestOf, said } from './command.ts';
import { one } from '../args.ts';
import { readScenarios, refOf } from '../scenarios/index.ts';
import { affected } from '../affected/index.ts';
import { changedFiles } from '../compare/index.ts';
import { commitOf } from '../git/index.ts';
import { RehearseError, usage } from '../errors.ts';

export const list: Command = {
  name: 'list',
  summary: 'Lists the scenarios, or, with --affected, those a change reaches and why.',
  usage: 'rehearse list [--affected <file>… | --since <ref>] [--on <checkout>] [--json]',
  spec: { valued: ['on', 'since'], bare: ['affected'] },
  async run(args, ctx) {
    const m = manifestOf(ctx);
    const checkout = checkoutOf(m, one(args, 'on'), ctx.cwd);
    const read = await readScenarios(m, checkout);
    const since = one(args, 'since');
    const isAffected = args.flags.has('affected') || since !== null;
    if (args.positional.length && !isAffected) throw usage('Name files only with --affected.');
    const row = (s: (typeof read.scenarios)[number], reachedBy?: string[]) => ({
      ...refOf(s),
      world: s.world,
      person: s.person,
      service: s.service,
      ...(reachedBy && { reachedBy }),
    });
    if (!isAffected) {
      const out = {
        v: 1 as const,
        by: 'all',
        graph: null,
        said: null,
        scenarios: read.scenarios.map((s) => row(s)),
        refused: read.refused,
      };
      const byArea = new Map<string, string[]>();
      for (const s of read.scenarios)
        byArea.set(s.area, [...(byArea.get(s.area) ?? []), `  ${s.kind.padEnd(5)}  ${s.id}`]);
      const text = [...byArea].map(([area, lines]) => `${area}\n${lines.join('\n')}`).join('\n\n');
      return said(
        out,
        `${text || 'No scenarios yet.'}${read.refused.length ? `\n\nnot read:\n${read.refused.map((r) => `  ${r.file}${r.line ? `:${r.line}` : ''}: ${r.says}`).join('\n')}` : ''}\n`,
      );
    }
    let files = args.positional;
    if (since) {
      const commit = commitOf(checkout, since);
      if (!commit) throw new RehearseError('git', `Rehearse can't find ${since} in ${checkout}.`);
      files = [...files, ...changedFiles(checkout, commit)];
    }
    if (files.length === 0) throw usage('Name the files the change touches, or give --since <ref>.');
    const reach = await affected(m, checkout, files, read.scenarios);
    const out = {
      v: 1 as const,
      by: reach.by,
      graph: reach.graph,
      files: reach.files,
      ...(reach.inert.length && { inert: reach.inert }),
      said: reach.said,
      scenarios: reach.reached.map((r) => row(r.scenario, r.reachedBy)),
      refused: read.refused,
    };
    const text = [
      `${reach.reached.length} of ${read.scenarios.length} scenarios are reached by ${reach.files.length} file${reach.files.length === 1 ? '' : 's'}${reach.by === 'graph' ? ` (import graph: ${reach.graph})` : ''}.`,
      ...(reach.said ? [reach.said] : []),
      ...reach.reached.map(
        (r) => `  ${r.scenario.kind.padEnd(5)}  ${r.scenario.id}\n           ${r.reachedBy.join('; ')}`,
      ),
    ].join('\n');
    return said(out, `${text}\n`);
  },
};
