import { createInterface } from 'node:readline';
import type { Command, Context } from './command.ts';
import { checkoutOf, manifestOf } from './command.ts';
import { one } from '../args.ts';
import { stepWords } from '../drive/index.ts';
import { usage } from '../errors.ts';
import { withoutKeys, withoutKeysDeep } from '../keys/index.ts';
import { startLiveTry, type LiveTry, type TryEvent } from '../live/index.ts';
import { interruptsUntilWritten } from '../record/index.ts';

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
--json, it prints one try-event per line as it happens.`,
  spec: { valued: ['service', 'base', 'on', 'world', 'as'], bare: [] },
  async run(args, ctx) {
    if (args.positional.length > 1) throw usage('rehearse try takes one scenario at most.');
    const m = manifestOf(ctx);
    const on = one(args, 'on');
    const live = await startLiveTry({
      manifest: m,
      scenario: args.positional[0] ?? null,
      service: one(args, 'service'),
      base: one(args, 'base'),
      checkout: on === null ? null : checkoutOf(m, on, ctx.cwd),
      world: one(args, 'world'),
      as: one(args, 'as'),
      cwd: ctx.cwd,
      progress: ctx.progress,
    });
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
