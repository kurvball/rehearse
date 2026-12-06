#!/usr/bin/env node
import { parseArgs } from './args.ts';
import { columns, GLOBAL_BARE, GLOBAL_VALUED, COMMANDS, type Context, type Said } from './commands/index.ts';
import { errorJson, RehearseError, usage } from './errors.ts';
import { withoutKeys, withoutKeysDeep } from './keys/index.ts';
import { VERSION } from './version.ts';

export const USAGE = `Rehearse ${VERSION}: rehearse a change before it ships.

Usage: rehearse <command> [options]

Commands:
${columns(COMMANDS.map((c) => [c.name, c.summary]))}

Every command takes:
  --json             Prints one JSON object (schema/v1/<command>.schema.json), and nothing else on stdout.
  --manifest <file>  The rehearse.yaml to read. Default: $REHEARSE_MANIFEST, then rehearse.yaml here or above.
  --help             Says how to use the command.

rehearse --version prints the version.
`;

function helpOf(name: string): string {
  const c = COMMANDS.find((x) => x.name === name);
  if (!c) return USAGE;
  return `${c.summary}\n\nUsage: ${c.usage}\n`;
}

export async function main(argv: readonly string[], ctx: Omit<Context, 'manifest' | 'json'>): Promise<Said> {
  const out = await answered(argv, { ...ctx, progress: (line) => ctx.progress(withoutKeys(line)) });
  return { ...out, json: withoutKeysDeep(out.json), text: withoutKeys(out.text) };
}

async function answered(argv: readonly string[], ctx: Omit<Context, 'manifest' | 'json'>): Promise<Said> {
  const json = argv.includes('--json');
  const words = argv.filter((a) => a !== '--json');
  const name = words[0];
  const rest = words.slice(1);
  const endOfFlags = rest.indexOf('--');
  if (json) rest.splice(endOfFlags === -1 ? rest.length : endOfFlags, 0, '--json');
  try {
    if (name === undefined || name === '--help' || name === 'help')
      return { json: { v: 1, usage: USAGE }, text: USAGE, code: 0 };
    if (name === '--version' || name === 'version')
      return { json: { v: 1, version: VERSION }, text: `${VERSION}\n`, code: 0 };
    const command = COMMANDS.find((c) => c.name === name);
    if (!command)
      throw usage(`Rehearse has no command “${name}”. It has ${COMMANDS.map((c) => c.name).join(', ')}.`);
    if (command.ownGrammar) {
      const given: string[] = [];
      let manifest: string | null = null;
      for (let i = 0; i < rest.length; i += 1) {
        if (rest[i] === '--manifest') manifest = rest[++i] ?? null;
        else if (rest[i]!.startsWith('--manifest=')) manifest = rest[i]!.slice('--manifest='.length);
        else if (rest[i] === '--help')
          return { json: { v: 1, usage: helpOf(command.name) }, text: helpOf(command.name), code: 0 };
        else given.push(rest[i]!);
      }
      return await command.run(
        { positional: given, values: new Map(), flags: new Set() },
        { ...ctx, manifest, json },
      );
    }
    const args = parseArgs(
      rest,
      { valued: [...command.spec.valued, ...GLOBAL_VALUED], bare: [...command.spec.bare, ...GLOBAL_BARE] },
      command.name,
    );
    if (args.flags.has('help'))
      return { json: { v: 1, usage: helpOf(command.name) }, text: helpOf(command.name), code: 0 };
    return await command.run(args, { ...ctx, manifest: args.values.get('manifest')?.at(-1) ?? null, json });
  } catch (error) {
    const out = errorJson(error);
    const code = error instanceof RehearseError ? error.exit : 1;
    const text = `${out.error.says}\n${code === 2 && name ? `\n${helpOf(name)}` : ''}`;
    if (
      !(error instanceof RehearseError) &&
      error instanceof Error &&
      error.stack &&
      process.env.REHEARSE_DEBUG
    )
      return { json: out, text: `${text}${error.stack}\n`, code, refused: true };
    return { json: out, text, code, refused: true };
  }
}

const written = (stream: NodeJS.WriteStream, text: string): Promise<void> =>
  new Promise((resolve) => stream.write(text, () => resolve()));

async function cli(): Promise<void> {
  const argv = process.argv.slice(2);
  const out = await main(argv, {
    cwd: process.cwd(),
    env: process.env,
    progress: (line) => void process.stderr.write(`${line}\n`),
  });
  const printedItsOwnJsonAsItWent = out.json === null;
  if (argv.includes('--json') && !printedItsOwnJsonAsItWent)
    await written(process.stdout, `${JSON.stringify(out.json)}\n`);
  else if (out.text) await written(out.refused ? process.stderr : process.stdout, out.text);
  process.exitCode = out.code;
}

function stopWhatItBroughtUpOn(signal: NodeJS.Signals, code: number): void {
  process.once(signal, () => {
    process.stderr.write(`Stopping what Rehearse brought up (${signal}).\n`);
    void import('./exec.ts')
      .then((e) => e.endWhatRunsHere())
      .then(() => import('./services/index.ts'))
      .then((s) => s.downStartedHere())
      .finally(() => process.exit(code));
  });
}

const invoked = process.argv[1]
  ? await import('node:fs').then((fs) => fs.realpathSync(process.argv[1]!))
  : '';
const here = await import('node:url').then((u) => u.fileURLToPath(import.meta.url));
if (invoked === here) {
  stopWhatItBroughtUpOn('SIGINT', 130);
  stopWhatItBroughtUpOn('SIGTERM', 143);
  await cli();
}
