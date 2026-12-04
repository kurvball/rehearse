import { api, staticCopy } from './client/index.ts';
import { createList } from './features/list/index.ts';
import { createScenario } from './features/scenario/index.ts';
import { h, liveRegion, state, type Index } from './primitives/index.ts';

const sides = h('span', { class: 'sides', id: 'sides' });
const line = h('span', { class: 'line', id: 'line' });
const copyNotice = staticCopy ? h('p', { class: 'copy', role: 'note' }) : null;

const baseWords = (i: Index): string =>
  `${i.base.ref ?? 'a folder'}${i.base.commit ? `@${i.base.commit.slice(0, 8)}` : ''}`;
const headWords = (i: Index): string =>
  `${i.head.commit ? i.head.commit.slice(0, 8) : (i.head.ref ?? i.head.path)}${i.head.dirty ? ' + changes' : ''}`;

function renderTop(): void {
  const i = state.index;
  if (!i) return;
  sides.replaceChildren('base ', h('code', {}, baseWords(i)), ' · head ', h('code', {}, headWords(i)));
  line.textContent = i.line ?? 'Not compared yet: rehearse compare, or Compare on a scenario.';
  copyNotice?.replaceChildren(
    'A static copy of the comparison of ',
    h('code', {}, headWords(i)),
    ' with ',
    h('code', {}, baseWords(i)),
    '. ',
    h('code', {}, 'rehearse stage'),
    ' runs it live.',
  );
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
  ...(copyNotice ? [copyNotice] : []),
  h('div', { class: 'body' }, list.element, scenario.element),
  liveRegion,
);

await loadIndex().catch((e: Error) => list.showError(e.message));
if (state.id) await scenario.select(state.id);
