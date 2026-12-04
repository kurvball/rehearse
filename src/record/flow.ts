import path from 'node:path';
import { stringify } from 'yaml';
import type { Step } from '../drive/index.ts';
import { readYaml } from '../manifest/index.ts';
import { validate } from '../schema.ts';

export const PASSWORD = '<password>';

export const PASSWORD_NOTE = `Rehearse never records what is typed in a password field: write the password this flow signs in with in place of ${PASSWORD}.`;

export const MOST_STEPS = 60;

const MOST_WORDS = 120;

export interface FlowHead {
  name: string;
  service: string | null;
  piece: string | null;
  start: string | null;
  world: string | null;
  person: string | null;
}

export interface Taken {
  step: Step;
  note: string | null;
}

export interface Warning {
  line: number | null;
  step: number | null;
  says: string;
}

export interface Written {
  text: string;
  steps: Step[];
  warnings: Warning[];
}

export function nameFromFile(file: string): string {
  const words = path
    .basename(file)
    .replace(/(\.flow)?\.ya?ml$/i, '')
    .replace(/[-_.\s]+/g, ' ')
    .trim();
  const name = words ? `${words[0]!.toUpperCase()}${words.slice(1)}` : 'A recorded flow';
  return name.slice(0, MOST_WORDS).trim();
}

const wordsOf = (step: Step): string => step.click ?? step.fill ?? step.snapshot ?? '';

const fits = (t: Taken): boolean => wordsOf(t.step).length <= MOST_WORDS;

const typesSomething = (t: Taken): boolean => t.step.type !== '';

function ordered(step: Step): Step {
  const { role, with: text, ...verb } = step;
  return { ...verb, ...(role !== undefined && { role }), ...(text !== undefined && { with: text }) };
}

export function flowOf(head: FlowHead, taken: readonly Taken[], notes: readonly string[]): Written | null {
  const typing = taken.filter(typesSomething);
  const fitting = typing.filter(fits);
  const kept = fitting.slice(0, MOST_STEPS);
  if (kept.length === 0) return null;
  const steps = kept.map((t) => ordered(t.step));
  const flow = {
    name: head.name,
    ...(head.piece ? { piece: head.piece } : head.service ? { service: head.service } : {}),
    ...(head.start && { start: head.start }),
    ...(head.world && { world: head.world }),
    ...(head.person && { person: head.person }),
    steps,
  };
  const invalid = validate('flow', flow);
  if (invalid.length) throw new Error(`Rehearse wrote a flow it can’t read: ${invalid[0]!.says}`);
  const text = stringify(flow, { lineWidth: 0 });
  const read = readYaml(text, 'flow.yaml');
  const tooLong = typing.length - fitting.length;
  const over = fitting.length - kept.length;
  return {
    text,
    steps,
    warnings: [
      ...kept.flatMap((t, i) =>
        t.note ? [{ line: read.lineOf(['steps', String(i)]) ?? null, step: i + 1, says: t.note }] : [],
      ),
      ...notes.map((says) => ({ line: null, step: null, says })),
      ...(tooLong
        ? [
            {
              line: null,
              step: null,
              says: `${tooLong === 1 ? 'A step was' : `${tooLong} steps were`} left out: a flow names things in up to ${MOST_WORDS} characters, and ${tooLong === 1 ? 'its name is' : 'their names are'} longer.`,
            },
          ]
        : []),
      ...(over
        ? [
            {
              line: null,
              step: null,
              says: `A flow takes up to ${MOST_STEPS} steps, so the ${over === 1 ? 'last step was' : `last ${over} steps were`} left out: record the rest as a flow of its own.`,
            },
          ]
        : []),
    ],
  };
}
