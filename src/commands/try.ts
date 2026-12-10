import { createInterface } from 'node:readline';
import type { Command, Context, Said } from './command.ts';
import { checkoutOf, GLOBAL_VALUED, manifestOf, said } from './command.ts';
import { one, type Args } from '../args.ts';
import { stepWords } from '../drive/index.ts';
import { usage } from '../errors.ts';
import { withoutKeys, withoutKeysDeep } from '../keys/index.ts';
import {
  eventsWithin,
  isTryStep,
  openLiveTry,
  pointInTheBackground,
  startInTheBackground,
  stopInTheBackground,
  TRY_STEP_FLAGS,
  TRY_STEP_WORDS,
  TRY_STEPS,
  type LiveTry,
  type Side,
  type TryEvent,
  type TryEvents,
  type TryStep,
} from '../live/index.ts';
import { interruptsUntilWritten } from '../record/index.ts';

const CDP_PORTS = 'REHEARSE_TRY_CDP_PORTS';
const SCALE = 'REHEARSE_TRY_SCALE';
const WAITS_AT_MOST = 600;
const WHOLE = /^[0-9]+$/;

function devtoolsOf(env: NodeJS.ProcessEnv): Record<Side, number> | null {
  const given = env[CDP_PORTS];
  if (!given) return null;
  const ports = given.split(',').map(Number);
  if (
    ports.length !== 2 ||
    ports[0] === ports[1] ||
    ports.some((p) => !Number.isInteger(p) || p < 1 || p > 65_535)
  )
    throw usage(
      `$${CDP_PORTS} is two ports from 1 to 65535, the base's then the head's: 9301,9302, not “${given}”.`,
    );
  return { base: ports[0]!, head: ports[1]! };
}

function scaleOf(env: NodeJS.ProcessEnv): number | null {
  const given = env[SCALE];
  if (!given) return null;
  const scale = Number(given);
  if (!Number.isFinite(scale) || scale < 1 || scale > 3)
    throw usage(`$${SCALE} is how many pixels each side draws a point with, from 1 to 3: 2, not “${given}”.`);
  return scale;
}

function countOf(args: Args, flag: string, most: number): number {
  const given = one(args, flag);
  if (given === null) return 0;
  const n = Number(given);
  if (!WHOLE.test(given) || n > most)
    throw usage(`--${flag} is a whole number from 0 to ${most}, not “${given}”.`);
  return n;
}

const written = (text: string): Promise<void> =>
  new Promise((resolve) => process.stdout.write(text, () => resolve()));

function eventText(event: TryEvent): string {
  switch (event.type) {
    case 'ready': {
      const steps = event.steps.map((step, i) => `  ${i + 1}. ${stepWords(step)}`).join('\n');
      return [
        `The base${event.base.ref ? ` (${event.base.ref})` : ''} is at ${event.base.url}; the head is at ${event.head.url}.`,
        ...(event.scenario ? [`${event.scenario} has ${event.steps.length} steps:`, steps] : []),
      ].join('\n');
    }
    case 'step':
      return `The ${event.side} did step ${event.index + 1}: ${stepWords(event.step)}.`;
    case 'off':
      return `The ${event.side}: ${stepWords(event.step)}, which isn't a step the flow has next.`;
    case 'pointed':
      return `Pointed at on the ${event.side}: ${event.quote}`;
    case 'mail':
      return `Mail on the ${event.side}: “${event.message.subject ?? '(no subject)'}” to ${event.message.to.join(', ')}.`;
    case 'ended':
      return event.says;
  }
}

function eventsText(r: TryEvents): string {
  const lines = r.events.length ? r.events.map(eventText) : ['Nothing new yet.'];
  if (!r.ended) lines.push(`Read on with \`rehearse try events --since ${r.next}\`.`);
  else if (!r.events.some((e) => e.type === 'ended')) lines.push('The try has ended.');
  return `${withoutKeys(lines.join('\n'))}\n`;
}

async function inTheBackground(step: TryStep, args: Args, ctx: Context): Promise<Said> {
  for (const flag of args.values.keys())
    if (!TRY_STEP_FLAGS[step].includes(flag) && !(GLOBAL_VALUED as readonly string[]).includes(flag))
      throw usage(`rehearse try ${step} takes no --${flag}.`);
  const words = args.positional.slice(1);
  if (words.length > (TRY_STEP_WORDS[step] === null ? 0 : 1))
    throw usage(
      `rehearse try ${step} takes ${TRY_STEP_WORDS[step] ? `one <${TRY_STEP_WORDS[step]}>` : 'no words'}.`,
    );
  const m = manifestOf(ctx);
  let r: TryEvents;
  if (step === 'start') {
    const on = one(args, 'on');
    r = await startInTheBackground({
      manifest: m,
      scenario: words[0] ?? null,
      service: one(args, 'service'),
      base: one(args, 'base'),
      checkout: on === null ? null : checkoutOf(m, on, ctx.cwd),
      world: one(args, 'world'),
      as: one(args, 'as'),
      cwd: ctx.cwd,
      devtools: devtoolsOf(ctx.env),
      scale: scaleOf(ctx.env),
      progress: ctx.progress,
    });
  } else if (step === 'events')
    r = await eventsWithin(
      m,
      countOf(args, 'since', Number.MAX_SAFE_INTEGER),
      countOf(args, 'wait', WAITS_AT_MOST) * 1000,
    );
  else if (step === 'point') {
    const side = words[0];
    if (side !== 'base' && side !== 'head')
      throw usage('Say which side to point at: rehearse try point base, or rehearse try point head.');
    r = await pointInTheBackground(m, side);
  } else r = await stopInTheBackground(m);
  return said(r, eventsText(r));
}

function listenForWhatIsTyped(live: LiveTry, ctx: Context): () => void {
  const lines = createInterface({ input: process.stdin });
  lines.on('line', (line) => {
    const [verb, side, ...more] = line.trim().split(/\s+/);
    if (verb === 'stop' && side === undefined) void live.stop();
    else if (verb === 'point' && (side === 'base' || side === 'head') && more.length === 0)
      void live
        .point(side)
        .catch((error: Error) => ctx.progress(`Rehearse couldn't point on the ${side}: ${error.message}`));
    else if (verb) ctx.progress(`Type point base, point head or stop, not “${line.trim()}”.`);
  });
  return () => lines.close();
}

export const tryLive: Command = {
  name: 'try',
  summary:
    "Opens the base and the head side by side for a person to try, and ticks a flow's steps as they take them.",
  usage: `rehearse try [<scenario>] [--service <name>] [--base <ref|./folder>] [--on <checkout>] [--world <name>] [--as <person>] [--json]

Brings the services up on the base and on the head, signs the person in on both, and opens each in a Chromium window,
side by side. With a flow, each of its steps ticks on a side as the person takes it. Type point base or point head,
then click an element on that side, to quote it by its accessible name; Alt-click quotes one too. The click doesn't
reach the page. Close a window, type stop, or press Ctrl-C to end: Rehearse brings down what it brought up. With
--json, it prints one try-event per line as it happens.

For a program, the same try runs in the background, one step at a time:

  rehearse try start [<scenario>] [--service <name>] [--base <ref|./folder>] [--on <checkout>] [--world <name>] [--as <person>]
      Opens the try as above and answers once both sides are up.
  rehearse try events [--since <n>] [--wait <n>]
      The events from the nth on, counted from 0, waiting up to --wait seconds (600 at most) for one.
  rehearse try point <side>
      Quotes the next element the person clicks on that side, base or head.
  rehearse try stop
      Ends the try and brings down what it brought up.

Each step answers with the events it has to tell and next, the count to pass as --since (schema try-events).`,
  spec: { valued: ['service', 'base', 'on', 'world', 'as', 'since', 'wait'], bare: [] },
  steps: { verbs: TRY_STEPS, flags: TRY_STEP_FLAGS, words: TRY_STEP_WORDS },
  async run(args, ctx) {
    const [first] = args.positional;
    if (isTryStep(first)) return inTheBackground(first, args, ctx);
    if (args.positional.length > 1) throw usage('rehearse try takes one scenario at most.');
    for (const flag of ['since', 'wait'])
      if (args.values.has(flag)) throw usage(`--${flag} is for rehearse try events.`);
    const m = manifestOf(ctx);
    const on = one(args, 'on');
    const devtools = devtoolsOf(ctx.env);
    const scale = scaleOf(ctx.env);
    const { live } = await openLiveTry(
      {
        manifest: m,
        scenario: args.positional[0] ?? null,
        service: one(args, 'service'),
        base: one(args, 'base'),
        checkout: on === null ? null : checkoutOf(m, on, ctx.cwd),
        world: one(args, 'world'),
        as: one(args, 'as'),
        cwd: ctx.cwd,
        progress: ctx.progress,
      },
      { ...(devtools ? { devtools } : {}), ...(scale === null ? {} : { scale }) },
    );
    const interrupts = interruptsUntilWritten();
    void interrupts.hold().then(() => live.stop());
    const stopListening = listenForWhatIsTyped(live, ctx);
    ctx.progress('Type point base or point head to quote what you click next there, or stop to end.');
    try {
      for await (const event of live.events)
        await written(
          ctx.json ? `${JSON.stringify(withoutKeysDeep(event))}\n` : `${withoutKeys(eventText(event))}\n`,
        );
    } finally {
      stopListening();
      interrupts.release();
    }
    return { json: null, text: '', code: 0 };
  },
};
