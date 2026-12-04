import type { Command } from './command.ts';
import { manifestOf, said } from './command.ts';
import { worldsOut } from '../worlds/index.ts';

export const worlds: Command = {
  name: 'worlds',
  summary: 'The named starting states, each with the chain it is built from.',
  usage: 'rehearse worlds [--json]',
  spec: { valued: [], bare: [] },
  async run(_args, ctx) {
    const out = worldsOut(manifestOf(ctx));
    if (out.worlds.length === 0)
      return said(out, 'This manifest declares no worlds: scenarios start from what the services hold.\n');
    const lines = out.worlds.map(
      (w) =>
        `${w.name}${w.default ? ' (default)' : ''}${w.describe ? ` — ${w.describe}` : ''}${w.chain.length > 1 ? `\n  built from ${w.chain.join(' → ')}` : ''}`,
    );
    return said(out, `${lines.join('\n')}\n`);
  },
};
