import path from 'node:path';
import type { Command } from './command.ts';
import { said } from './command.ts';
import { announce } from './announce.ts';
import { answer } from './answer.ts';
import { compare } from './compare.ts';
import { drive } from './drive.ts';
import { list } from './list.ts';
import { stepsToolOf, toolOf } from './tools.ts';
import { stage } from './stage.ts';
import { tryLive } from './try.ts';
import { usage } from '../errors.ts';
import { serveOnStdio, type Tool } from '../mcp/index.ts';

export const TOOLS: readonly Tool[] = [
  toolOf(list, { output: 'list', annotations: { readOnlyHint: true, idempotentHint: true } }),
  toolOf(compare, {
    output: 'comparison',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    notArguments: ['gate', 'preview'],
  }),
  stepsToolOf(drive, { output: 'drive', annotations: { readOnlyHint: false, idempotentHint: false } }),
  toolOf(announce, {
    output: 'announce',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    notArguments: ['format'],
  }),
  toolOf(answer, {
    output: 'try',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }),
  stepsToolOf(tryLive, {
    output: 'try-events',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }),
  stepsToolOf(stage, {
    output: 'stage-state',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }),
];

const inWords = (names: readonly string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

export const mcp: Command = {
  name: 'mcp',
  summary: `Serves ${inWords(TOOLS.map((t) => t.name))} as MCP tools on stdio, each answering with its command's --json object.`,
  usage: `rehearse mcp

An MCP client starts it, talks to it over stdin and stdout, and stops it: it opens no port.
Each call runs the command in this folder, as \`rehearse <command> --json\` would.`,
  spec: { valued: [], bare: [] },
  async run(args, ctx) {
    if (ctx.json) throw usage('rehearse mcp speaks MCP on stdout, so it takes no --json.');
    if (args.positional.length) throw usage(`rehearse mcp takes no words, not “${args.positional[0]}”.`);
    await serveOnStdio(TOOLS, {
      cwd: ctx.cwd,
      env: ctx.manifest ? { ...ctx.env, REHEARSE_MANIFEST: path.resolve(ctx.cwd, ctx.manifest) } : ctx.env,
      log: ctx.progress,
    });
    return said(null, '', 0);
  },
};
