import path from 'node:path';
import type { Command, Context, Said } from './command.ts';
import { announceFromOf, checkoutOf, GLOBAL_VALUED, manifestOf, said } from './command.ts';
import { many, one, type Args } from '../args.ts';
import { refsOf } from '../repositories/index.ts';
import { alive } from '../services/index.ts';
import { errorText, usage } from '../errors.ts';
import {
  baseWords,
  headWords,
  isStageStep,
  STAGE_START_FLAGS,
  STAGE_STEPS,
  STARTED_FOR,
  stageDown,
  stageState,
  stageUp,
  startStage,
  writeStaticCopy,
  type StageState,
  type StageStep,
} from '../stage/index.ts';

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

const STEP_FLAGS: Record<StageStep, readonly string[]> = { start: STAGE_START_FLAGS, status: [], stop: [] };
const STEP_WORDS: Record<StageStep, null> = { start: null, status: null, stop: null };

function stateText(r: StageState): string {
  const s = r.stage;
  if (r.step === 'stop')
    return s ? `The stage at ${s.url} stopped.\n` : 'No stage was running for this repository.\n';
  if (!s) return 'No stage is running for this repository: rehearse stage start starts one.\n';
  const comparing = `comparing ${s.head ?? 'this checkout'} with ${s.base ?? 'the base'}`;
  return `${r.step === 'start' ? 'The stage started' : 'The stage runs'} at ${s.url} (pid ${s.pid}), ${comparing}.\nrehearse stage stop stops it.\n`;
}

const LOOKS_FOR_ITS_STARTER_EVERY_MS = 500;

function whileItsStarterLives(given: string | undefined): () => void {
  const starter = Number(given);
  if (!Number.isInteger(starter) || starter <= 0) return () => undefined;
  let done = false;
  const look = () => {
    if (done || alive(starter)) return;
    done = true;
    clearInterval(looking);
    process.emit('SIGTERM', 'SIGTERM');
  };
  const looking = setInterval(look, LOOKS_FOR_ITS_STARTER_EVERY_MS);
  setImmediate(look);
  return () => {
    done = true;
    clearInterval(looking);
  };
}

export async function untilInterrupted<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const interrupted = new AbortController();
  const abort = () => interrupted.abort();
  process.once('SIGINT', abort);
  process.once('SIGTERM', abort);
  try {
    return await work(interrupted.signal);
  } finally {
    process.off('SIGINT', abort);
    process.off('SIGTERM', abort);
  }
}

async function inTheBackground(step: StageStep, args: Args, ctx: Context): Promise<Said> {
  for (const flag of args.values.keys())
    if (!STEP_FLAGS[step].includes(flag) && !(GLOBAL_VALUED as readonly string[]).includes(flag))
      throw usage(`rehearse stage ${step} takes no --${flag}.`);
  if (args.positional.length > 1) throw usage(`rehearse stage ${step} takes no words.`);
  const m = manifestOf(ctx);
  let r: StageState;
  if (step === 'start') {
    const given = one(args, 'port');
    const announce = one(args, 'announce');
    r = await untilInterrupted((signal) =>
      stageUp({
        signal,
        manifest: m,
        cwd: ctx.cwd,
        base: one(args, 'base'),
        head: one(args, 'head'),
        baseRepositories: refsOf(many(args, 'base-repository'), 'base-repository'),
        headRepositories: refsOf(many(args, 'head-repository'), 'head-repository'),
        port: given === null ? null : portOf(given).port,
        announce: announce ? path.resolve(ctx.cwd, announce) : null,
        announceFrom: announceFromOf(args),
        said: many(args, 'said'),
        progress: ctx.progress,
      }),
    );
  } else if (step === 'status') r = await stageState(m);
  else r = await stageDown(m);
  return said(r, stateText(r));
}

export const stage: Command = {
  name: 'stage',
  summary:
    "Serves the stage: every scenario on one page, in Base, Head and Diff, with Works, Doesn't and a note.",
  usage: `rehearse stage [--base <ref|checkout>] [--head <ref|checkout>] [--base-repository <name=ref|folder>]… [--head-repository <name=ref|folder>]… [--port <port>] [--announce <file>] [--announce-from changesets] [--said <scenario>]… [--static <dir>]

It runs until you stop it (Ctrl-C, or rehearse stage stop), and stops the services it brought up.
Compare on the stage reads the announcement as rehearse compare does.
With --static <dir>, it writes the stage of the latest comparison into <dir> as plain files, for any static host, and exits.

For a program, the same stage runs in the background, one step at a time:

  rehearse stage start [--base <ref|checkout>] [--head <ref|checkout>] [--base-repository <name=ref|folder>]… [--head-repository <name=ref|folder>]… [--port <port>] [--announce <file>] [--announce-from changesets] [--said <scenario>]…
      Starts the stage as above and answers once it is up.
  rehearse stage status
      Whether a stage runs for this repository, and where.
  rehearse stage stop
      Stops it, with the services it brought up.

Each step answers with whether a stage runs, and the stage it started, found or stopped (schema stage-state).`,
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
  steps: { verbs: STAGE_STEPS, flags: STEP_FLAGS, words: STEP_WORDS },
  async run(args, ctx) {
    const [first] = args.positional;
    if (isStageStep(first)) return inTheBackground(first, args, ctx);
    if (first !== undefined)
      throw usage(`rehearse stage takes a step, start, status or stop, or no word, not “${first}”.`);
    const dir = one(args, 'static');
    if (dir !== null) return staticCopy(dir, args, ctx);
    const m = manifestOf(ctx);
    const { port, anyPort } = portOf(one(args, 'port'));
    const announce = one(args, 'announce');
    const starter = ctx.env[STARTED_FOR];
    delete process.env[STARTED_FOR];
    const stopsWithItsStarter = whileItsStarterLives(starter);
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
    }).finally(stopsWithItsStarter);
    process.stdout.write(
      ctx.json
        ? `${JSON.stringify({ v: 1, url: s.url, port: s.port, pid: process.pid })}\n`
        : `The stage is at ${s.url}\nStop it with Ctrl-C, or rehearse stage stop.\n`,
    );
    const code = await new Promise<number>((resolve) => {
      let stopping = false;
      const stopWithTheServicesItBroughtUp = (exit: number) => () => {
        if (stopping) return;
        stopping = true;
        s.forget();
        void s.close().finally(() => resolve(exit));
      };
      process.once('SIGINT', stopWithTheServicesItBroughtUp(0));
      process.once('SIGTERM', stopWithTheServicesItBroughtUp(0));
      void s.stopAsked.then(stopWithTheServicesItBroughtUp(0));
      process.once('uncaughtException', (error) => {
        process.stderr.write(`The stage stopped: ${errorText(error)}\n`);
        stopWithTheServicesItBroughtUp(1)();
      });
    });
    return said(null, '', code);
  },
};
