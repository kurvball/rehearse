import { api } from './client/index.ts';
import { createList } from './features/list/index.ts';
import { createScenario } from './features/scenario/index.ts';
import { h, liveRegion, state, type Index } from './primitives/index.ts';

const sides = h('span', { class: 'sides', id: 'sides' });
const line = h('span', { class: 'line', id: 'line' });

function renderTop(): void {
  const i = state.index;
  if (!i) return;
  sides.replaceChildren(
    'base ',
    h('code', {}, `${i.base.ref}${i.base.commit ? `@${i.base.commit.slice(0, 8)}` : ''}`),
    ' · head ',
    h(
      'code',
      {},
      `${i.head.commit ? i.head.commit.slice(0, 8) : i.head.path}${i.head.dirty ? ' + changes' : ''}`,
    ),
  );
  line.textContent = i.line ?? 'Not compared yet: rehearse compare, or Compare on a scenario.';
}

async function loadIndex(): Promise<void> {
  state.index = await api<Index>('/api/index');
  renderTop();
  list.render();
}

const list = createList((id) => void scenario.select(id));
const scenario = createScenario({ chosen: () => list.render(), compared: loadIndex });

document.body.append(
  h('header', { class: 'top' }, h('span', { class: 'brand' }, 'Rehearse'), sides, line),
  h('div', { class: 'body' }, list.element, scenario.element),
  liveRegion,
);

await loadIndex().catch((e: Error) => list.showError(e.message));
if (state.id) await scenario.select(state.id);
