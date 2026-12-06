import type { Command } from './command.ts';
import { checkoutOf, manifestOf, said } from './command.ts';
import { one } from '../args.ts';
import { RehearseError } from '../errors.ts';
import { messagesIn, type Message } from '../inbox/index.ts';
import { INBOX, type Manifest } from '../manifest/index.ts';
import { liveServices } from '../services/index.ts';

export async function inboxOut(m: Manifest, checkout: string, to: string | null) {
  if (!m.inbox)
    throw new RehearseError(
      'no_inbox',
      'The manifest has no inbox: add inbox: {} to rehearse.yaml, and give a service {{inbox_url}}.',
    );
  const up = (await liveServices(m, checkout)).find((r) => r.name === INBOX);
  return {
    v: 1 as const,
    checkout,
    url: up?.url ?? null,
    messages: up?.scratch ? messagesIn(up.scratch, to) : [],
  };
}

const messageText = (message: Message): string =>
  [
    `${message.id}  ${message.at.slice(0, 16).replace('T', ' ')}  ${message.from ?? '(no sender)'} → ${message.to.join(', ')}`,
    `  ${message.subject ?? '(no subject)'}`,
    ...message.links.map((link) => `  ${link}`),
  ].join('\n');

export const inbox: Command = {
  name: 'inbox',
  summary: "What Rehearse's test inbox kept: the mail services sent it while it was up.",
  usage: `rehearse inbox [--on <checkout>] [--to <address>] [--json]

With inbox: {} in rehearse.yaml, Rehearse runs its own SMTP server as the service inbox, and a service that names
{{inbox_url}} or {{inbox_port}} brings it up first. It sends nothing on. It keeps mail only while it is up.`,
  spec: { valued: ['on', 'to'], bare: [] },
  async run(args, ctx) {
    const m = manifestOf(ctx);
    const out = await inboxOut(m, checkoutOf(m, one(args, 'on'), ctx.cwd), one(args, 'to'));
    if (out.url === null)
      return said(
        out,
        `Rehearse's inbox isn't up in ${out.checkout}: it comes up with a service that names {{inbox_url}}, or with rehearse up inbox.\n`,
      );
    if (out.messages.length === 0) return said(out, `Rehearse's inbox at ${out.url} has kept nothing yet.\n`);
    return said(
      out,
      `Rehearse's inbox at ${out.url} kept ${out.messages.length === 1 ? 'one message' : `${out.messages.length} messages`}:\n\n${out.messages.map(messageText).join('\n\n')}\n`,
    );
  },
};
