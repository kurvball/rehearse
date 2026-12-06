import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Command } from './command.ts';
import { columns, said } from './command.ts';
import { detect, printable, type Detected, type Finding } from '../detect/index.ts';
import { MANIFEST_FILE, manifestFrom, STARTER } from '../manifest/index.ts';
import { RehearseError } from '../errors.ts';

const label = (f: Finding): string => (f.name ? `${f.kind} ${f.name}` : f.kind);

const NEXT_SAYS = [
  'reads the manifest and every scenario file',
  'lists every scenario it found',
  'on a change: runs each scenario on the base and here, and compares them',
];

function detectedText(file: string, d: Detected): string {
  const written = d.findings.filter((f) => f.written);
  const left = d.findings.filter((f) => !f.written);
  const nextOf = (f: Finding): [string, string][] => (f.next ? [['', printable(f.next)]] : []);
  return [
    `Wrote ${file} from what the repository has.`,
    '',
    ...(written.length
      ? [
          'Found and written:',
          columns(
            written.flatMap((f) => [
              [label(f), printable(`${f.why}  (${f.from})`)] as [string, string],
              ...nextOf(f),
            ]),
          ),
        ]
      : ['It found nothing to fill in, so every block is commented: keep the ones this repository has.']),
    ...(left.length
      ? [
          '',
          'Found, not written:',
          columns(
            left.flatMap((f) => [
              [label(f), printable(`${f.from}: ${f.why}`)] as [string, string],
              ...nextOf(f),
            ]),
          ),
        ]
      : []),
    '',
    'Next:',
    columns(d.next.map((command, i) => [command, NEXT_SAYS[i] ?? ''])),
    '',
  ].join('\n');
}

export const init: Command = {
  name: 'init',
  summary:
    'Writes a starter rehearse.yaml in this folder, every block commented, or with --detect, filled in from what it finds.',
  usage:
    "rehearse init [--detect] [--force] [--json]\n\n--detect looks at the repository and fills in what it finds: the base branch, prepare, services, the keys they read by name, and scenarios.\nEach block says what it was detected from; what it found but couldn't write is named, with the next step.",
  spec: { valued: [], bare: ['detect', 'force'] },
  async run(args, ctx) {
    const file = path.join(ctx.cwd, MANIFEST_FILE);
    const there = existsSync(file);
    if (there && !args.flags.has('force'))
      throw new RehearseError('exists', `${file} is already there. Give --force to replace it.`);
    if (!args.flags.has('detect')) {
      writeFileSync(file, STARTER);
      return said(
        { v: 1, file, replaced: there },
        `Wrote ${file}.\nKeep the blocks this repository has, then run \`rehearse check\`.\n`,
      );
    }
    const { text, detected } = detect(ctx.cwd);
    manifestFrom(text, file);
    writeFileSync(file, text);
    return said({ v: 1, file, replaced: there, detected }, detectedText(file, detected));
  },
};
