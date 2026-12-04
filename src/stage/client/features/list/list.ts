import { staticCopy } from '../../client/index.ts';
import { h, redrawKeepingFocus, state, verdictWords, type Row } from '../../primitives/index.ts';

export interface List {
  element: HTMLElement;
  render(): void;
  showError(message: string): void;
}

const typingIn = (el: Element | null): boolean => el?.tagName === 'INPUT' || el?.tagName === 'TEXTAREA';

export function createList(choose: (id: string) => void): List {
  let query = '';
  const groups = h('div', { id: 'scenarios', class: 'groups' });
  const find = h('input', {
    id: 'find',
    type: 'search',
    placeholder: 'Find a scenario',
    autocomplete: 'off',
    oninput: (e: Event) => {
      query = (e.target as HTMLInputElement).value;
      render();
    },
  });
  const element = h(
    'nav',
    { class: 'list', 'aria-label': 'Scenarios' },
    h('label', { class: 'find' }, h('span', { class: 'sr-only' }, 'Find a scenario'), find),
    groups,
  );
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !typingIn(document.activeElement)) {
      e.preventDefault();
      find.focus();
    }
  });

  function render(): void {
    const i = state.index;
    if (!i) return;
    const q = query.toLowerCase();
    const rows = i.scenarios.filter(
      (s) => !q || `${s.name} ${s.id} ${s.kind} ${s.area}`.toLowerCase().includes(q),
    );
    const areas = new Map<string, Row[]>();
    for (const r of rows) areas.set(r.area, [...(areas.get(r.area) ?? []), r]);
    redrawKeepingFocus(groups, () =>
      groups.replaceChildren(
        ...(rows.length === 0
          ? [
              h(
                'p',
                { class: 'note', style: 'padding: 0 14px' },
                q
                  ? `Nothing matches “${query}”.`
                  : staticCopy
                    ? 'This comparison holds no scenario.'
                    : 'This repository has no scenarios yet.',
              ),
            ]
          : []),
        ...[...areas].map(([area, items]) =>
          h(
            'section',
            { class: 'group' },
            h('h2', {}, area),
            items.map((r) => {
              const verdict = r.verdict ? verdictWords(r.verdict) : 'Not compared';
              return h(
                'button',
                {
                  class: 'item',
                  type: 'button',
                  'aria-current': r.id === state.id ? 'true' : 'false',
                  title: r.id,
                  'data-key': `item ${r.id}`,
                  onclick: () => choose(r.id),
                },
                h('span', { class: `dot ${r.verdict ?? ''}`, title: verdict, 'aria-hidden': 'true' }),
                h('span', { class: 'kind' }, r.kind),
                h('span', { class: 'name' }, r.name),
                h('span', { class: 'sr-only' }, `, ${verdict.toLowerCase()}`),
              );
            }),
          ),
        ),
      ),
    );
  }

  return {
    element,
    render,
    showError: (message) =>
      groups.replaceChildren(h('p', { class: 'error', role: 'alert', style: 'padding: 0 14px' }, message)),
  };
}
