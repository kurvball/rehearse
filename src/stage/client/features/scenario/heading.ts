import { staticCopy } from '../../client/index.ts';
import { h, verdictWords, type Detail } from '../../primitives/index.ts';

export function heading(d: Detail): HTMLElement {
  const c = d.comparison;
  return h(
    'section',
    { class: 'head' },
    h('h1', {}, d.scenario.name),
    h(
      'div',
      { class: 'where' },
      `${d.scenario.kind} · ${d.scenario.file}${d.scenario.line ? `:${d.scenario.line}` : ''}`,
    ),
    h(
      'div',
      { class: 'row' },
      c
        ? h(
            'span',
            { class: `verdict ${c.verdict}` },
            h('span', { class: `dot ${c.verdict}` }),
            verdictWords(c.verdict),
          )
        : h('span', { class: 'verdict' }, staticCopy ? 'Not compared' : 'Not compared yet'),
      c?.said === 'announced' && c.why
        ? h('span', { class: 'why' }, `Announced: ${c.why}`)
        : c?.said === 'edited'
          ? h('span', { class: 'why' }, 'Its own definition was edited.')
          : null,
      c?.verdict === 'fails' && c.failsOnBase
        ? h('span', { class: 'why' }, 'It fails on the base too: not this change’s doing.')
        : null,
      (d.notRun ?? []).map((n) =>
        h('span', { class: 'why' }, `It didn't run on the ${n.side} (${n.step}): ${n.says}`),
      ),
    ),
  );
}

export const problem = (text: string): HTMLElement => h('p', { class: 'error', role: 'alert' }, text);
