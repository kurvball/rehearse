import { api } from '../../client/index.ts';
import {
  disableKeepingFocus,
  enableAgain,
  h,
  say,
  state,
  type DetailWithTries,
  type Mode,
  type Speaker,
  type Try,
} from '../../primitives/index.ts';

interface UnsavedTry {
  works: boolean | null;
  note: string;
}

const unsavedTriesKeptAcrossDraws = new Map<string, UnsavedTry>();

const whoSaid = (s: Speaker): string =>
  `${s.kind === 'person' ? s.name : `${s.name} (${s.kind})`}${s.onBehalfOf ? ` for ${s.onBehalfOf}` : ''}`;

const tryLine = (t: Try) =>
  h(
    'li',
    {},
    `${t.works ? '✓ Works' : '✗ Doesn’t'} · ${t.mode}${t.speaker ? ` · ${whoSaid(t.speaker)}` : ''}${t.note ? ` · “${t.note}”` : ''} · ${new Date(t.at).toLocaleString()}`,
  );

export function tryPanel(d: DetailWithTries, mode: Mode): HTMLElement {
  const id = d.scenario.id;
  const unsaved = unsavedTriesKeptAcrossDraws.get(id) ?? { works: null, note: '' };
  unsavedTriesKeptAcrossDraws.set(id, unsaved);
  let saving = false;
  const note = h('textarea', {
    'aria-label': 'A note',
    placeholder: 'What you saw (optional)',
    'data-key': 'note',
    value: unsaved.note,
    oninput: (e: Event) => (unsaved.note = (e.target as HTMLTextAreaElement).value),
  });
  const choice = (works: boolean, words: string) =>
    h(
      'button',
      {
        class: `btn choice ${works ? 'works' : 'doesnt'}`,
        type: 'button',
        'aria-pressed': String(unsaved.works === works),
        'data-key': works ? 'works' : 'doesnt',
      },
      words,
    );
  const yes = choice(true, 'Works');
  const no = choice(false, 'Doesn’t');
  const save = h(
    'button',
    { class: 'btn primary', type: 'button', disabled: unsaved.works === null, 'data-key': 'save' },
    'Save',
  );
  const pick = (v: boolean) => {
    unsaved.works = v;
    yes.setAttribute('aria-pressed', String(v));
    no.setAttribute('aria-pressed', String(!v));
    save.disabled = false;
  };
  yes.addEventListener('click', () => pick(true));
  no.addEventListener('click', () => pick(false));
  const list = h('ul', { class: 'tries', 'aria-label': 'Earlier tries' }, d.tries.slice(0, 5).map(tryLine));
  save.addEventListener('click', () => {
    if (unsaved.works === null || saving) return;
    saving = true;
    disableKeepingFocus(save);
    api<Try>('/api/try', {
      id,
      works: unsaved.works,
      note: unsaved.note,
      mode,
      world: state.world,
      person: state.person,
      ...(state.index?.you && { speaker: state.index.you }),
    })
      .then((t) => {
        d.tries.unshift(t);
        list.prepend(tryLine(t));
        unsaved.note = '';
        note.value = '';
        say('Saved.');
      })
      .catch((e: Error) => {
        list.prepend(h('li', { class: 'error' }, e.message));
        say(e.message);
      })
      .finally(() => {
        saving = false;
        enableAgain(save);
      });
  });
  return h(
    'section',
    { class: 'try', 'aria-label': 'Your try' },
    h('span', { class: 'q' }, 'Did it work?'),
    yes,
    no,
    note,
    save,
    list,
  );
}
