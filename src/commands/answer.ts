import type { Command } from './command.ts';
import { checkoutOf, manifestOf, said } from './command.ts';
import { one } from '../args.ts';
import { RehearseError, usage } from '../errors.ts';
import {
  ANSWER_MODES,
  nameIn,
  recordAnswer,
  SPEAKER_KINDS,
  speakerIn,
  type Speaker,
  type TryLine,
} from '../stage/index.ts';

const BY = `--by <kind:name>, the kind ${SPEAKER_KINDS.join(', ')}: --by agent:Lead`;

function speakerOf(by: string | null, forWhom: string | null): Speaker {
  if (by === null) throw usage(`Say who answered with ${BY}.`);
  if (forWhom !== null && nameIn(forWhom) === null)
    throw usage('Say whom the answer is for with --for <name>, one line of up to 200 characters.');
  const colon = by.indexOf(':');
  try {
    return speakerIn({
      kind: by.slice(0, Math.max(colon, 0)),
      name: by.slice(colon + 1),
      ...(forWhom !== null && { onBehalfOf: forWhom }),
    })!;
  } catch (error) {
    if (error instanceof RehearseError)
      throw usage(`Say who answered with ${BY}, each name up to 200 characters, not “${by}”.`);
    throw error;
  }
}

const whoSaid = (s: Speaker): string =>
  `${s.kind === 'person' ? s.name : `${s.name} (${s.kind})`}${s.onBehalfOf ? ` for ${s.onBehalfOf}` : ''}`;

const lineText = (t: TryLine): string =>
  `Kept: ${t.works ? '✓ Works' : '✗ Doesn’t'} for ${t.scenario} (${t.mode})${t.speaker ? `, by ${whoSaid(t.speaker)}` : ''}${t.verdict ? `; it was ${t.verdict}` : ''}.\n`;

export const answer: Command = {
  name: 'answer',
  summary: "Keeps a Works or Doesn't for a scenario, with who gave it, as the stage keeps one.",
  usage: `rehearse answer <scenario> (--works | --doesnt) --by <kind:name> [--for <person>] [--note <text>] [--mode base|head|diff] [--world <name>] [--as <person>] [--base <ref|./folder>] [--on <checkout>] [--json]

Adds one line to .rehearse/tries.jsonl, as Works or Doesn't on the stage does, with the verdict of the latest
comparison of this base and head. --by says who answered: person, agent, teammate or system, and a name. An agent
answering for a person names them with --for: --by agent:Lead --for Robin.`,
  spec: {
    valued: ['by', 'for', 'note', 'mode', 'world', 'as', 'base', 'on'],
    bare: ['works', 'doesnt'],
  },
  async run(args, ctx) {
    const [scenario, ...more] = args.positional;
    if (!scenario || more.length) throw usage('rehearse answer takes one scenario.');
    const works = args.flags.has('works');
    if (works === args.flags.has('doesnt')) throw usage('Say whether it works: --works or --doesnt.');
    const mode = one(args, 'mode') ?? 'head';
    if (!ANSWER_MODES.includes(mode)) throw usage(`--mode is ${ANSWER_MODES.join(', ')}, not “${mode}”.`);
    const speaker = speakerOf(one(args, 'by'), one(args, 'for'));
    const m = manifestOf(ctx);
    const on = one(args, 'on');
    const line = await recordAnswer({
      manifest: m,
      scenario,
      works,
      speaker,
      note: one(args, 'note') ?? '',
      mode,
      world: one(args, 'world'),
      as: one(args, 'as'),
      base: one(args, 'base'),
      checkout: on === null ? null : checkoutOf(m, on, ctx.cwd),
      cwd: ctx.cwd,
    });
    return said(line, lineText(line));
  },
};
