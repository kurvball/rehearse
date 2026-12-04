import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Command, Context, Said } from './command.ts';
import { checkoutOf, manifestOf, said } from './command.ts';
import { one, type Args } from '../args.ts';
import { flushDriving, readWalk } from '../drive/index.ts';
import { RehearseError, usage } from '../errors.ts';
import type { Manifest } from '../manifest/index.ts';
import {
  flowOf,
  fromTheWalk,
  nameFromFile,
  interruptsUntilWritten,
  recordAPerson,
  type FlowHead,
  type Interrupts,
  type Taken,
  type Warning,
} from '../record/index.ts';
import { readScenarios } from '../scenarios/index.ts';

const CDP_PORT = 'REHEARSE_RECORD_CDP_PORT';
const MOST_WORDS = 120;
const TAKEN_FROM_THE_DRIVE = ['service', 'world', 'as', 'start'] as const;

interface Recorded {
  from: 'drive' | 'person';
  head: Omit<FlowHead, 'name'>;
  taken: Taken[];
  notes: string[];
  left: string | null;
  nothing: string;
}

function portOf(env: NodeJS.ProcessEnv): number | null {
  const given = env[CDP_PORT];
  if (!given) return null;
  const port = Number(given);
  if (!Number.isInteger(port) || port < 1 || port > 65_535)
    throw usage(`$${CDP_PORT} is a port, from 1 to 65535, not “${given}”.`);
  return port;
}

const counted = (n: number, single: string, plural: string) => `${n} ${n === 1 ? single : plural}`;

async function fromTheDrive(m: Manifest): Promise<Recorded> {
  await flushDriving(m.dir);
  const walk = readWalk(m.dir);
  if (!walk)
    throw new RehearseError(
      'no_steps',
      'No drive has run here to record: walk the product with `rehearse drive start` and its steps first.',
    );
  const from = fromTheWalk(walk);
  const left = [
    from.failed ? counted(from.failed, 'failed step', 'failed steps') : '',
    from.looks ? counted(from.looks, 'look', 'looks') : '',
  ].filter(Boolean);
  return {
    from: 'drive',
    head: from.head,
    taken: from.taken,
    notes: from.notes,
    left: left.length ? `Left out ${left.join(' and ')}.` : null,
    nothing: `The latest drive, begun ${walk.began.since}, took no step a flow keeps: a click, fill, type, key, or a snapshot of a named element that worked.`,
  };
}

async function fromAPerson(m: Manifest, args: Args, ctx: Context, interrupts: Interrupts): Promise<Recorded> {
  const watched = await recordAPerson(m, checkoutOf(m, null, ctx.cwd), {
    service: one(args, 'service'),
    world: one(args, 'world'),
    as: one(args, 'as'),
    start: one(args, 'start'),
    devtoolsPort: portOf(ctx.env),
    interrupts,
    progress: ctx.progress,
  });
  return {
    from: 'person',
    ...watched,
    left: null,
    nothing: 'Nothing was recorded: the window closed before a click, a fill or a key Rehearse could name.',
  };
}

function warningText(file: string, w: Warning): string {
  return `${w.line === null ? file : `${file}:${w.line}`}: ${w.says}`;
}

export const record: Command = {
  name: 'record',
  summary:
    'Writes a flow from a click-through, every step by accessible name: the steps a drive took, or what you do in a browser window.',
  usage: `rehearse record <file> [--from-drive | --service <name> [--world <name>] [--as <person>] [--start <path>]] [--name <words>] [--force] [--json]

--from-drive writes the steps the current or latest \`rehearse drive\` took.
Otherwise it brings the service up as \`rehearse drive start\` does, opens it in a Chromium window and records
each click, fill, choice and key you make there, until you close the window or press Ctrl-C.
Either way it writes <file> as a flow, prints it, and says what to check in it.`,
  spec: { valued: ['service', 'world', 'as', 'start', 'name'], bare: ['from-drive', 'force'] },
  async run(args, ctx) {
    const [file, ...more] = args.positional;
    if (!file) throw usage('Name the flow file to write, such as flows/sign-in.flow.yaml.');
    if (more.length) throw usage(`rehearse record writes one file, not “${more[0]}” too.`);
    if (!/\.ya?ml$/i.test(file))
      throw usage(
        "rehearse record writes YAML: end the file's name in .flow.yaml, such as flows/sign-in.flow.yaml.",
      );
    const fromDrive = args.flags.has('from-drive');
    const both = TAKEN_FROM_THE_DRIVE.find((flag) => args.values.has(flag));
    if (fromDrive && both)
      throw usage(
        `--from-drive takes the service, world, person and start the drive began with, so it takes no --${both}.`,
      );
    const name = one(args, 'name') ?? nameFromFile(file);
    if (name.length > MOST_WORDS) throw usage(`--name takes up to ${MOST_WORDS} characters.`);
    const m = manifestOf(ctx);
    const abs = path.resolve(ctx.cwd, file);
    const force = args.flags.has('force');
    const there = existsSync(abs);
    if (there && !force)
      throw new RehearseError('exists', `${file} is already there. Give --force to replace it.`);
    const interrupts = interruptsUntilWritten();
    try {
      const recorded = fromDrive ? await fromTheDrive(m) : await fromAPerson(m, args, ctx, interrupts);
      return await writeTheFlow(m, ctx, { file, abs, name, force, there }, recorded);
    } finally {
      interrupts.release();
    }
  },
};

interface Writing {
  file: string;
  abs: string;
  name: string;
  force: boolean;
  there: boolean;
}

async function writeTheFlow(
  m: Manifest,
  ctx: Context,
  { file, abs, name, force, there }: Writing,
  recorded: Recorded,
): Promise<Said> {
  const written = flowOf({ name, ...recorded.head }, recorded.taken, recorded.notes);
  if (!written) throw new RehearseError('no_steps', `${recorded.nothing} Rehearse wrote no file.`);
  mkdirSync(path.dirname(abs), { recursive: true });
  try {
    writeFileSync(abs, written.text, { flag: force ? 'w' : 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST')
      throw new RehearseError(
        'exists',
        `${file} appeared while Rehearse recorded. Give --force to replace it.`,
      );
    throw error;
  }
  const checkout = checkoutOf(m, null, ctx.cwd);
  const read = await readScenarios(m, checkout, ['flow']);
  const scenario = read.scenarios.find((s) => path.resolve(s.abs) === abs);
  const warnings: Warning[] = [
    ...written.warnings,
    ...(scenario
      ? []
      : [
          {
            line: null,
            step: null,
            says: `rehearse.yaml's scenarios.flows doesn't list ${path.relative(checkout, abs)}, so \`rehearse run\` won't find it: add a glob that matches it, such as 'flows/*.flow.yaml'.`,
          },
        ]),
  ];
  const shown = path.relative(ctx.cwd, abs) || abs;
  const out = {
    v: 1 as const,
    file: abs,
    from: recorded.from,
    replaced: there,
    steps: written.steps,
    warnings,
  };
  const after = [
    ...(recorded.left ? [recorded.left] : []),
    ...warnings.map((w) => warningText(shown, w)),
    ...(scenario ? [`Run it: rehearse run ${scenario.id}`] : []),
  ];
  const text = [`Wrote ${shown}:`, '', written.text.trimEnd(), ...(after.length ? ['', ...after] : [])];
  return said(out, `${text.join('\n')}\n`);
}
