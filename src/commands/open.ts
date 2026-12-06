import type { Command } from './command.ts';
import { manifestOf, said } from './command.ts';
import { one } from '../args.ts';
import { RehearseError, usage } from '../errors.ts';
import { readScenarios } from '../scenarios/index.ts';
import { runningStage, stageUp } from '../stage/index.ts';
import { checkoutOf } from './command.ts';
import { portOf, untilInterrupted } from './stage.ts';

export const open: Command = {
  name: 'open',
  summary: "Prints the stage's address for a scenario, starting the stage when none is running.",
  usage:
    'rehearse open <scenario> [--no-start] [--port <port>] [--json]\n\nThe address is the link a pull request carries.',
  spec: { valued: ['port'], bare: ['no-start'] },
  async run(args, ctx) {
    const id = args.positional[0];
    if (!id) throw usage('Name the scenario to open: rehearse list shows their ids.');
    const m = manifestOf(ctx);
    const given = one(args, 'port');
    const { port, anyPort } = portOf(given);
    const checkout = checkoutOf(m, null, ctx.cwd);
    const read = await readScenarios(m, checkout);
    if (!read.scenarios.some((s) => s.id === id))
      throw new RehearseError('no_scenario', `There is no scenario “${id}”. rehearse list shows them.`);
    const running = await runningStage(m);
    if (!running && args.flags.has('no-start'))
      throw new RehearseError(
        'stage',
        'No stage is running for this repository: run rehearse stage start, or open without --no-start.',
      );
    const started = !running;
    const at =
      running?.url ??
      (
        await untilInterrupted((signal) =>
          stageUp({ manifest: m, cwd: ctx.cwd, port: anyPort ? null : port, progress: ctx.progress, signal }),
        )
      ).stage!.url;
    const url = `${at}?s=${encodeURIComponent(id)}`;
    return said(
      { v: 1, url, scenario: id, started },
      `${url}\n${started ? 'The stage started for it; rehearse stage stop stops it.\n' : ''}`,
    );
  },
};
