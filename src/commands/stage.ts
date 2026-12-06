import path from 'node:path';
import type { Command, Context, Said } from './command.ts';
import { announceFromOf, checkoutOf, manifestOf, said } from './command.ts';
import { many, one, type Args } from '../args.ts';
import { refsOf } from '../repositories/index.ts';
import { errorText, usage } from '../errors.ts';
import { baseWords, headWords, startStage, writeStaticCopy } from '../stage/index.ts';

export const DEFAULT_STAGE_PORT = 4400;

const ONLY_FOR_A_LIVE_STAGE = ['head', 'port', 'announce', 'announce-from', 'said'];

function staticCopy(dir: string, args: Args, ctx: Context): Said {
  const live = ONLY_FOR_A_LIVE_STAGE.find((flag) => args.values.has(flag));
  if (live)
    throw usage(
      `--static copies the latest comparison as it is and starts no stage, so it takes no --${live}.`,
    );
  const m = manifestOf(ctx);
  const copy = writeStaticCopy(m, path.resolve(ctx.cwd, dir), {
    head: checkoutOf(m, null, ctx.cwd),
    base: one(args, 'base') ?? m.base,
    cwd: ctx.cwd,
  });
  return said(
    copy,
    `Wrote a static copy of the comparison of ${headWords(copy.head)} with ${baseWords(copy.base)} to ${copy.dir}: ${copy.scenarios} scenario${copy.scenarios === 1 ? '' : 's'}.\nServe the folder with any static file server; a browser won't run it opened from disk.\n`,
  );
}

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
    'rehearse stage [--base <ref|checkout>] [--head <ref|checkout>] [--base-repository <name=ref|folder>]… [--head-repository <name=ref|folder>]… [--port <port>] [--announce <file>] [--announce-from changesets] [--said <scenario>]… [--static <dir>]\n\nIt runs until you stop it (Ctrl-C), and stops the services it brought up.\nCompare on the stage reads the announcement as rehearse compare does.\nWith --static <dir>, it writes the stage of the latest comparison into <dir> as plain files, for any static host, and exits.',
  spec: {
    valued: [
      'base',
      'head',
      'base-repository',
      'head-repository',
      'port',
      'announce',
      'announce-from',
      'said',
      'static',
    ],
    bare: [],
  },
  async run(args, ctx) {
    const dir = one(args, 'static');
    if (dir !== null) return staticCopy(dir, args, ctx);
    const m = manifestOf(ctx);
    const { port, anyPort } = portOf(one(args, 'port'));
    const announce = one(args, 'announce');
    const s = await startStage({
      manifest: m,
      repo: checkoutOf(m, null, ctx.cwd),
      cwd: ctx.cwd,
      head: one(args, 'head'),
      base: one(args, 'base'),
      headRepositories: refsOf(many(args, 'head-repository'), 'head-repository'),
      baseRepositories: refsOf(many(args, 'base-repository'), 'base-repository'),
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
