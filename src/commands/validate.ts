import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Command } from './command.ts';
import { said } from './command.ts';
import { usage } from '../errors.ts';
import { placeOf, SCHEMAS, validate as check, type SchemaName } from '../schema.ts';
import { readYaml } from '../manifest/index.ts';

const readStdin = async (): Promise<string> => {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
};

export const validate: Command = {
  name: 'validate',
  summary:
    "Checks a JSON or YAML file (or stdin) against one of Rehearse's schemas, and says what is wrong where.",
  usage: `rehearse validate <schema> [<file>] [--json]\n\nSchemas: ${SCHEMAS.join(', ')}.\nWith no file, it reads stdin: rehearse services --json | rehearse validate services`,
  spec: { valued: [], bare: [] },
  async run(args, ctx) {
    const [name, file] = args.positional;
    if (!name || !(SCHEMAS as readonly string[]).includes(name))
      throw usage(`Name a schema: ${SCHEMAS.join(', ')}.`);
    const text = file ? readFileSync(path.resolve(ctx.cwd, file), 'utf8') : await readStdin();
    const read = readYaml(text, file ?? 'stdin');
    const oneLine = !text.trim().includes('\n');
    const errors = check(name as SchemaName, read.value).map((e) => {
      const line = oneLine ? undefined : read.lineOf(e.at, e.key);
      return { at: placeOf(e.at), ...(line !== undefined && { line }), says: e.says };
    });
    const out = { v: 1 as const, ok: errors.length === 0, schema: name, file: file ?? null, errors };
    const text2 = out.ok
      ? `${file ?? 'It'} meets the ${name} schema.\n`
      : `${errors.map((e) => `✗ ${e.line ? `line ${e.line}: ` : ''}${e.says}`).join('\n')}\n`;
    return said(out, text2, out.ok ? 0 : 1);
  },
};
