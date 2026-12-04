import { api, staticCopy } from '../../client/index.ts';
import {
  disableKeepingFocus,
  enableAgain,
  h,
  say,
  state,
  type Observation,
  type Side,
} from '../../primitives/index.ts';
import type { View, ViewContext } from './context.ts';
import { differencesOrCompare, failuresOf, pretty, sideObs } from './parts.ts';

const callEditsKeptAcrossDraws = new Map<string, string>();

function answerOf(ctx: ViewContext, o: Observation | null, title: string): HTMLElement {
  const seen = o?.observed as {
    status?: number | null;
    contentType?: string | null;
    body?: unknown;
    who?: string;
    request?: string;
  } | null;
  if (!o || !seen)
    return h(
      'div',
      {},
      h('h3', {}, title),
      o
        ? (failuresOf(o) ?? ctx.notRunYet('head'))
        : h('p', { class: 'note' }, staticCopy ? 'Not run in this comparison.' : 'Not run yet.'),
    );
  const ok = typeof seen.status === 'number' && seen.status < 400;
  return h(
    'div',
    {},
    h('h3', {}, title),
    h(
      'div',
      { class: 'answer-head' },
      h('span', { class: `code-badge ${ok ? 'ok' : 'bad'}` }, String(seen.status ?? '—')),
      h('span', {}, seen.contentType ?? ''),
      h('span', { class: 'note' }, seen.who ? `as ${seen.who}` : ''),
    ),
    h('pre', {}, pretty(seen.body)),
    failuresOf(o),
  );
}

function asCompared(ctx: ViewContext, side: Side): HTMLElement {
  const o = sideObs(ctx, side);
  const request = (o?.observed as { request?: string } | null)?.request;
  return h(
    'div',
    { class: 'split' },
    h('div', {}, h('h3', {}, 'Request'), h('pre', {}, request ?? '—')),
    answerOf(ctx, o, side === 'base' ? 'On the base' : 'On the head'),
  );
}

export const callView: View = (ctx) => {
  if (ctx.mode === 'diff')
    return h(
      'div',
      {},
      differencesOrCompare(ctx),
      h(
        'div',
        { class: 'split' },
        answerOf(ctx, ctx.detail.base, 'On the base'),
        answerOf(ctx, ctx.detail.head, 'On the head'),
      ),
    );
  const side = ctx.mode;
  if (staticCopy) return asCompared(ctx, side);
  const id = ctx.detail.scenario.id;
  const editor = h(
    'textarea',
    {
      class: 'code',
      'aria-label': 'The call, in Hurl',
      spellcheck: 'false',
      'data-key': 'call',
      oninput: (e: Event) => void callEditsKeptAcrossDraws.set(id, (e.target as HTMLTextAreaElement).value),
    },
    callEditsKeptAcrossDraws.get(id) ?? String(ctx.detail.spec?.text ?? ''),
  );
  const out = h(
    'div',
    {},
    answerOf(ctx, sideObs(ctx, side), side === 'base' ? 'On the base' : 'On the head'),
  );
  const send = h(
    'button',
    { class: 'btn primary', type: 'button', 'data-key': 'send' },
    `Send to the ${side}`,
  );
  let sending = false;
  send.addEventListener('click', () => {
    if (sending) return;
    sending = true;
    disableKeepingFocus(send);
    out.replaceChildren(h('p', { class: 'status' }, `Sending to the ${side}…`));
    say(`Sending to the ${side}…`);
    api<{
      status: number | null;
      contentType: string | null;
      body: unknown;
      who: string;
      failures: Observation['failures'];
    }>('/api/send', { id, side, text: editor.value, world: state.world, person: state.person })
      .then((a) => {
        out.replaceChildren(
          answerOf(
            ctx,
            {
              ok: a.failures.length === 0,
              failures: a.failures,
              broke: null,
              observed: { kind: 'call', ...a },
            },
            `Sent to the ${side}`,
          ),
        );
        say(`Sent to the ${side}${a.status === null ? '' : `: ${a.status}`}.`);
      })
      .catch((e: Error) => {
        out.replaceChildren(h('p', { class: 'error' }, e.message));
        say(e.message);
      })
      .finally(() => {
        sending = false;
        enableAgain(send);
      });
  });
  const own = String(ctx.detail.spec?.text ?? '');
  const putBack = h(
    'button',
    {
      class: 'btn',
      type: 'button',
      'data-key': 'put-back',
      onclick: () => {
        callEditsKeptAcrossDraws.delete(id);
        editor.value = own;
        editor.focus();
      },
    },
    'Put back',
  );
  return h(
    'div',
    { class: 'split' },
    h('div', {}, h('h3', {}, 'Request'), editor, h('p', {}, send, ' ', putBack)),
    out,
  );
};
