import type { Command } from './command.ts';
import { checkoutOf, manifestOf, said } from './command.ts';
import { one } from '../args.ts';
import { peopleOut, signIn } from '../people/index.ts';
import { liveServices } from '../services/index.ts';
import { baseVars } from '../run/index.ts';
import { fill } from '../manifest/index.ts';
import { RehearseError } from '../errors.ts';

export const people: Command = {
  name: 'people',
  summary: 'Who you can sign in as, and how real each person is. Tokens are printed only with --json.',
  usage: 'rehearse people [--on <checkout>] [--json]',
  spec: { valued: ['on'], bare: [] },
  async run(args, ctx) {
    const m = manifestOf(ctx);
    const checkout = checkoutOf(m, one(args, 'on'), ctx.cwd);
    const running = await liveServices(m, checkout);
    const needs = m.signIn?.service ?? null;
    let signed = null;
    let note: string | null = null;
    const hasTokens = m.signIn !== null || Object.values(m.people).some((p) => p.token !== null);
    if (needs && !running.some((r) => r.name === needs))
      note = `The sign-in needs the service ${needs} up in ${checkout}: \`rehearse up ${needs}\`.`;
    else if (hasTokens) {
      const vars = baseVars(m, checkout, running);
      try {
        signed = await signIn(m, { cwd: checkout, env: {}, fill: (t) => fill(t, vars) });
      } catch (error) {
        if (!(error instanceof RehearseError)) throw error;
        note = error.says;
      }
    } else note = 'No sign-in is declared, so no one has a token.';
    const out = peopleOut(m, signed, ctx.json, note);
    const names = Object.keys(out.about);
    if (names.length === 0) return said(out, `No people are declared.${note ? ` ${note}` : ''}\n`);
    const lines = names.map((name) => {
      const p = out.about[name]!;
      const token = signed?.tokens[name];
      const has = token ? ` · token (${token.length} characters, hidden; --json prints it)` : '';
      return `${name}${p.default ? ' (default)' : ''} — ${p.real}${p.describe ? `: ${p.describe}` : ''}${has}`;
    });
    const vars = Object.keys(out.variables);
    return said(
      out,
      `${lines.join('\n')}${vars.length ? `\nvariables: ${vars.join(', ')}` : ''}${note ? `\n${note}` : ''}\n`,
    );
  },
};
