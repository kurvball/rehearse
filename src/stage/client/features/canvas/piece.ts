import { api, fileUrl, staticCopy } from '../../client/index.ts';
import { h, type Observation, type Side } from '../../primitives/index.ts';
import type { View, ViewContext } from './context.ts';
import { differencesOrCompare, sideObs } from './parts.ts';

interface Scheme {
  tree: string | null;
  threw: string | null;
  errors: string[];
  violations: { id: string; help: string }[];
  screenshot: string | null;
}

function live(ctx: ViewContext, side: Side): HTMLElement {
  const frame = h('iframe', {
    class: 'live',
    title: `${ctx.detail.scenario.name}, on the ${side}`,
    sandbox: 'allow-scripts allow-same-origin',
  });
  const box = h(
    'div',
    {},
    h('h3', {}, side === 'base' ? 'On the base' : 'On the head'),
    h('p', { class: 'status' }, 'Starting the canvas…'),
  );
  api<{ url: string }>(`/api/piece?id=${encodeURIComponent(ctx.detail.scenario.id)}&side=${side}`)
    .then((r) => {
      frame.src = r.url;
      box.replaceChildren(h('h3', {}, side === 'base' ? 'On the base' : 'On the head'), frame);
    })
    .catch((e: Error) => box.replaceChildren(h('h3', {}, side), h('p', { class: 'error' }, e.message)));
  return box;
}

const screenshotIn = (o: Observation | null, scheme: string): string | null =>
  o?.artifacts?.find((a) => a.kind === 'screenshot' && a.label === scheme)?.path ?? null;

function keptScreenshot(o: Observation | null, scheme: string): HTMLElement | null {
  const shot = staticCopy ? screenshotIn(o, scheme) : null;
  return shot ? h('img', { class: 'shot', src: fileUrl(shot), alt: `What Rehearse saw, ${scheme}` }) : null;
}

function seen(o: Observation | null): HTMLElement | null {
  const schemes = (o?.observed as { schemes?: Record<string, Scheme> } | null)?.schemes;
  if (!schemes) return null;
  return h(
    'div',
    {},
    Object.entries(schemes).map(([scheme, s]) =>
      h(
        'div',
        {},
        h('h3', {}, `What Rehearse saw, ${scheme}`),
        s.threw ? h('p', { class: 'error' }, `It threw: ${s.threw}`) : h('pre', {}, s.tree ?? ''),
        s.violations.length
          ? h(
              'ul',
              { class: 'diffs' },
              s.violations.map((v) => h('li', {}, h('span', { class: 'path' }, v.id), v.help)),
            )
          : null,
        s.errors.length ? h('pre', { class: 'error' }, s.errors.join('\n')) : null,
        keptScreenshot(o, scheme),
      ),
    ),
  );
}

const asCompared = (ctx: ViewContext, side: Side): HTMLElement =>
  h(
    'div',
    {},
    h('h3', {}, side === 'base' ? 'On the base' : 'On the head'),
    seen(sideObs(ctx, side)) ?? ctx.notRunYet(side),
  );

export const pieceView: View = (ctx) => {
  if (staticCopy)
    return ctx.mode === 'diff'
      ? h(
          'div',
          {},
          differencesOrCompare(ctx),
          h('div', { class: 'split' }, asCompared(ctx, 'base'), asCompared(ctx, 'head')),
        )
      : asCompared(ctx, ctx.mode);
  if (ctx.mode === 'diff')
    return h(
      'div',
      {},
      differencesOrCompare(ctx),
      h('div', { class: 'split' }, live(ctx, 'base'), live(ctx, 'head')),
      h('div', { class: 'split' }, seen(ctx.detail.base) ?? h('span'), seen(ctx.detail.head) ?? h('span')),
    );
  return h('div', {}, live(ctx, ctx.mode), seen(sideObs(ctx, ctx.mode)));
};
