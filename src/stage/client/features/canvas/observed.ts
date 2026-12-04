import { h } from '../../primitives/index.ts';
import type { View } from './context.ts';
import { differencesOrCompare, pretty, sideObs } from './parts.ts';

export const observedAsKept: View = (ctx) => {
  const side = ctx.mode === 'diff' ? 'head' : ctx.mode;
  const o = sideObs(ctx, side);
  return h(
    'div',
    {},
    h(
      'p',
      { class: 'note' },
      `Rehearse has no view for ${ctx.detail.scenario.kind} scenarios yet: here is what it observed.`,
    ),
    ctx.mode === 'diff' ? differencesOrCompare(ctx) : null,
    o ? h('pre', {}, pretty(o.observed)) : ctx.notRunYet(side),
  );
};

export const kindToCome =
  (kind: string): View =>
  (ctx) =>
    h(
      'div',
      {},
      h(
        'p',
        { class: 'note' },
        `${kind} scenarios come in a later version of Rehearse. Their view goes here.`,
      ),
      observedAsKept(ctx),
    );
