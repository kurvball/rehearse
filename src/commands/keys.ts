import type { Command } from './command.ts';
import { manifestOf, said } from './command.ts';
import { RehearseError, usage } from '../errors.ts';
import { keepKey, keyNamed, keysOut } from '../keys/index.ts';

async function typedHidden(name: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) {
    let text = '';
    for await (const chunk of stdin) text += String(chunk);
    return text.replace(/\r?\n$/, '');
  }
  process.stderr.write(`The key ${name} (it isn't shown), then Enter: `);
  stdin.setRawMode(true);
  stdin.setEncoding('utf8');
  return new Promise((resolve, reject) => {
    let typed = '';
    const done = (then: () => void) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', onData);
      stdin.off('end', onEnd);
      process.stderr.write('\n');
      then();
    };
    const onEnd = () => done(() => resolve(typed));
    const onData = (text: string) => {
      for (const c of text) {
        if (c === '\r' || c === '\n' || c === '\u0004') return done(() => resolve(typed));
        if (c === '\u0003')
          return done(() => reject(new RehearseError('usage', 'Nothing was kept.', { exit: 2 })));
        if (c === '\u007f' || c === '\b') typed = typed.slice(0, -1);
        else if (c >= ' ') typed += c;
      }
    };
    stdin.on('end', onEnd);
    stdin.on('data', onData).resume();
  });
}

export const keys: Command = {
  name: 'keys',
  summary:
    'The keys services need, where each comes from, and whether it is there; add one to this computer.',
  usage:
    'rehearse keys [add <key>] [--check] [--json]\n\nadd <key> keeps one key on this computer, read from stdin (not shown as you type it).',
  spec: { valued: [], bare: ['check'] },
  async run(args, ctx) {
    const m = manifestOf(ctx);
    const [verb, name, ...extra] = args.positional;
    if (verb === 'add') {
      if (!name || extra.length) throw usage('Name one key to add: rehearse keys add <key>.');
      keyNamed(m, name);
      const out = await keepKey(m, name, await typedHidden(name));
      return said(out, `${name} is kept on this computer, in ${out.kept}.\n`);
    }
    if (verb !== undefined) throw usage(`rehearse keys takes add, or nothing: not “${verb}”.`);
    const check = args.flags.has('check');
    const out = await keysOut(m, { check });
    if (out.keys.length === 0) return said(out, 'This manifest names no keys.\n');
    const lines = out.keys.map(
      (r) =>
        `${r.name}, from ${r.from ?? `this computer (${out.kept})`}${r.services.length ? `, for ${r.services.map((s) => `${s.service} as ${s.env}`).join(', ')}` : ''}${r.says ? `\n  ${r.says}` : ''}`,
    );
    const short = check && out.keys.some((r) => r.state !== 'found');
    return said(out, `${lines.join('\n')}\n`, short ? 1 : 0);
  },
};
