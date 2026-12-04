import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Command } from './command.ts';
import { said } from './command.ts';
import { MANIFEST_FILE, STARTER } from '../manifest/index.ts';
import { RehearseError } from '../errors.ts';

export const init: Command = {
  name: 'init',
  summary: 'Writes a starter rehearse.yaml in this folder, every block commented.',
  usage: 'rehearse init [--force] [--json]',
  spec: { valued: [], bare: ['force'] },
  async run(args, ctx) {
    const file = path.join(ctx.cwd, MANIFEST_FILE);
    const there = existsSync(file);
    if (there && !args.flags.has('force'))
      throw new RehearseError('exists', `${file} is already there. Give --force to replace it.`);
    writeFileSync(file, STARTER);
    return said(
      { v: 1, file, replaced: there },
      `Wrote ${file}.\nKeep the blocks this repository has, then run \`rehearse check\`.\n`,
    );
  },
};
