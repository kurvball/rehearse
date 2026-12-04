import { h, type Difference, type Observation, type Side } from '../../primitives/index.ts';
import type { ViewContext } from './context.ts';

export const sideObs = (ctx: ViewContext, side: Side): Observation | null =>
  side === 'base' ? ctx.detail.base : ctx.detail.head;

export const differencesOrCompare = (ctx: ViewContext): HTMLElement =>
  ctx.detail.comparison ? differencesList(ctx.detail.comparison.differences) : ctx.notComparedYet();

export function differencesList(diffs: readonly Difference[]): HTMLElement {
  if (!diffs.length)
    return h('p', { class: 'note' }, 'Nothing differs, once ids, times and opaque values are set aside.');
  return h(
    'ul',
    { class: 'diffs' },
    diffs.map((d) =>
      h(
        'li',
        {},
        h('span', { class: 'path' }, d.path),
        h(
          'span',
          {},
          h('del', {}, d.base),
          ' → ',
          h('ins', {}, d.head),
          d.count > 1 ? h('span', { class: 'note' }, ` in ${d.count} places`) : null,
        ),
      ),
    ),
  );
}

export function failuresOf(o: Observation | null): HTMLElement | null {
  if (!o) return null;
  if (o.broke) return h('p', { class: 'error' }, `It didn't run (${o.broke.step}): ${o.broke.says}`);
  if (!o.failures.length) return null;
  return h(
    'div',
    {},
    h('h3', {}, 'Fails'),
    h(
      'ul',
      { class: 'diffs' },
      o.failures.map((f) =>
        h(
          'li',
          {},
          h('span', { class: 'path' }, f.line ? `line ${f.line}` : f.step ? `step ${f.step}` : ''),
          h(
            'span',
            {},
            f.text,
            f.expected !== null || f.got !== null
              ? h('span', { class: 'note' }, ` · expected ${f.expected ?? '—'}, got ${f.got ?? '—'}`)
              : null,
          ),
        ),
      ),
    ),
  );
}

export function markLinesNotIn(text: string, other: string, kind: 'out' | 'in'): HTMLElement {
  const theirs = new Set(other.split('\n'));
  return h(
    'pre',
    {},
    text.split('\n').map((l) => h('span', { class: theirs.has(l) ? 'ln' : `ln ${kind}` }, l || ' ')),
  );
}

export const pretty = (v: unknown): string => (typeof v === 'string' ? v : JSON.stringify(v, null, 2));
