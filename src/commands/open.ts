import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Command } from './command.ts';
import { manifestOf, said } from './command.ts';
import { one } from '../args.ts';
import { RehearseError, usage } from '../errors.ts';
import { readScenarios } from '../scenarios/index.ts';
import { stateDir } from '../services/index.ts';
import { runningStage } from '../stage/index.ts';
import { checkoutOf } from './command.ts';
import { tail } from '../exec.ts';
import { portOf } from './stage.ts';

const cliFile = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  `cli${path.extname(fileURLToPath(import.meta.url))}`,
);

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
    let running = await runningStage(m);
    let started = false;
    if (!running && args.flags.has('no-start'))
      throw new RehearseError(
        'stage',
        'No stage is running for this repository: run rehearse stage, or open without --no-start.',
      );
    if (!running) {
      mkdirSync(path.join(stateDir(m.dir), 'logs'), { recursive: true });
      const log = path.join(stateDir(m.dir), 'logs', 'stage.log');
      const out = openSync(log, 'w');
      const child = spawn(
        process.execPath,
        [cliFile, 'stage', ...(anyPort ? [] : ['--port', String(port)]), '--manifest', m.file],
        {
          cwd: ctx.cwd,
          detached: true,
          windowsHide: true,
          stdio: ['ignore', out, out],
        },
      );
      closeSync(out);
      child.unref();
      const begun = Date.now();
      while (!running && Date.now() - begun < 60_000) {
        await new Promise((resolve) => setTimeout(resolve, 200));
        running = await runningStage(m);
        if (child.exitCode !== null) break;
      }
      if (!running)
        throw new RehearseError(
          'stage',
          `The stage didn't start: ${tail(readFileSync(log, 'utf8')) || 'it said nothing'}`,
        );
      started = true;
    }
    const url = `${running.url}?s=${encodeURIComponent(id)}`;
    return said(
      { v: 1, url, scenario: id, started },
      `${url}\n${started ? `The stage started for it; stop it with kill ${running.pid}.\n` : ''}`,
    );
  },
};
