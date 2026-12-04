import path from 'node:path';
import type { Command } from './command.ts';
import { announceFromOf, checkoutOf, manifestOf, said } from './command.ts';
import { many, one } from '../args.ts';
import { errorText, usage } from '../errors.ts';
import { startStage } from '../stage/index.ts';

export const DEFAULT_STAGE_PORT = 4400;

export function portOf(given: string | null): { port: number; anyPort: boolean } {
  if (given === null) return { port: DEFAULT_STAGE_PORT, anyPort: true };
  const port = /^\d+$/.test(given) ? Number(given) : NaN;
  if (!Number.isInteger(port) || port < 1 || port > 65_535)
    throw usage(`--port takes a port from 1 to 65535, not “${given}”.`);
  return { port, anyPort: false };
}

export const stage: Command = {
  name: 'stage',
  summary:
    "Serves the stage: every scenario on one page, in Base, Head and Diff, with Works, Doesn't and a note.",
  usage:
    'rehearse stage [--base <ref|checkout>] [--head <ref|checkout>] [--port <port>] [--announce <file>] [--announce-from changesets] [--said <scenario>]…\n\nIt runs until you stop it (Ctrl-C), and stops the services it brought up.\nCompare on the stage reads the announcement as rehearse compare does.',
  spec: { valued: ['base', 'head', 'port', 'announce', 'announce-from', 'said'], bare: [] },
  async run(args, ctx) {
    const m = manifestOf(ctx);
    const { port, anyPort } = portOf(one(args, 'port'));
    const announce = one(args, 'announce');
    const s = await startStage({
      manifest: m,
      repo: checkoutOf(m, null, ctx.cwd),
      cwd: ctx.cwd,
      head: one(args, 'head'),
      base: one(args, 'base'),
      port,
      anyPort,
      announce: announce ? path.resolve(ctx.cwd, announce) : null,
      announceFrom: announceFromOf(args),
      said: many(args, 'said'),
      progress: ctx.progress,
    });
    process.stdout.write(
      ctx.json
        ? `${JSON.stringify({ v: 1, url: s.url, port: s.port, pid: process.pid })}\n`
        : `The stage is at ${s.url}\nStop it with Ctrl-C, or kill ${process.pid}.\n`,
    );
    const code = await new Promise<number>((resolve) => {
      const stopWithTheServicesItBroughtUp = (exit: number) => () => {
        s.forget();
        void s.close().finally(() => resolve(exit));
      };
      process.once('SIGINT', stopWithTheServicesItBroughtUp(0));
      process.once('SIGTERM', stopWithTheServicesItBroughtUp(0));
      process.once('uncaughtException', (error) => {
        process.stderr.write(`The stage stopped: ${errorText(error)}\n`);
        stopWithTheServicesItBroughtUp(1)();
      });
    });
    return said(null, '', code);
  },
};
