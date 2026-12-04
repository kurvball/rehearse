import { api, staticCopy } from '../../client/index.ts';
import {
  disableKeepingFocus,
  h,
  redrawKeepingFocus,
  rememberInUrl,
  say,
  state,
  verdictWords,
  type DetailWithTries,
  type Mode,
  type Observation,
  type Side,
} from '../../primitives/index.ts';
import { viewOf } from '../canvas/index.ts';
import { tryPanel } from '../try/index.ts';
import { heading, problem } from './heading.ts';

export interface ScenarioStage {
  element: HTMLElement;
  select(id: string): Promise<void>;
}

export interface ScenarioHooks {
  chosen(): void;
  compared(): Promise<void>;
}

interface CompareAnswer {
  entry: unknown;
  line: string;
  notRun?: { says: string }[];
}

const whyNotCompared = (answer: CompareAnswer): string => answer.notRun?.[0]?.says ?? answer.line;

const MODES: readonly Mode[] = ['base', 'head', 'diff'];
const modeWords = (m: Mode): string => (m === 'base' ? 'Base' : m === 'head' ? 'Head' : 'Diff');

function chooser(
  label: string,
  key: string,
  options: string[],
  value: string | null,
  set: (v: string | null) => void,
): HTMLElement | null {
  if (options.length === 0) return null;
  return h(
    'label',
    {},
    label,
    h(
      'select',
      { 'data-key': key, onchange: (e: Event) => set((e.target as HTMLSelectElement).value || null) },
      [
        h('option', { value: '' }, '(its own)'),
        ...options.map((o) => h('option', { value: o, selected: o === value }, o)),
      ],
    ),
  );
}

export function createScenario(hooks: ScenarioHooks): ScenarioStage {
  const element = h(
    'main',
    { class: 'stage', id: 'stage' },
    h('p', { class: 'empty' }, 'Choose a scenario on the left.'),
  );
  let latestAsk = 0;
  let modeShown: HTMLElement | null = null;

  const render = () => redrawKeepingFocus(element, draw, () => modeShown);

  const notRunYet = (side: Side): HTMLElement =>
    staticCopy
      ? h('p', { class: 'note' }, `Not run on the ${side} in this comparison.`)
      : h(
          'p',
          { class: 'note' },
          `Not run on the ${side} yet. `,
          h(
            'button',
            { class: 'btn', type: 'button', 'data-key': `run ${side}`, onclick: () => void run(side) },
            `Run on the ${side}`,
          ),
        );

  const notComparedYet = (): HTMLElement =>
    staticCopy
      ? h('p', { class: 'note' }, 'Not compared in this comparison.')
      : h(
          'p',
          { class: 'note' },
          'Not compared yet. ',
          h(
            'button',
            { class: 'btn', type: 'button', 'data-key': 'compare', onclick: () => void compare() },
            'Compare',
          ),
        );

  function draw(): void {
    modeShown = null;
    const d = state.detail;
    if (!d) {
      element.replaceChildren(
        state.errorUntilNextAction
          ? problem(state.errorUntilNextAction)
          : h('p', { class: 'empty' }, state.id ? 'Opening the scenario…' : 'Choose a scenario on the left.'),
      );
      return;
    }
    const mode: Mode = state.mode ?? (d.comparison ? 'diff' : 'head');
    const doing = state.busyByScenario.get(d.scenario.id);
    const modes = h(
      'div',
      { class: 'modes', role: 'group', 'aria-label': 'What to show' },
      MODES.map((m) => {
        const button = h(
          'button',
          {
            type: 'button',
            'aria-pressed': m === mode ? 'true' : 'false',
            'data-key': `mode ${m}`,
            onclick: () => {
              state.mode = m;
              state.errorUntilNextAction = null;
              rememberInUrl();
              render();
            },
          },
          modeWords(m),
        );
        if (m === mode) modeShown = button;
        return button;
      }),
    );
    const go = h(
      'button',
      {
        class: 'btn primary',
        type: 'button',
        'data-key': 'go',
        onclick: () => void (mode === 'diff' ? compare() : run(mode)),
      },
      doing ?? (mode === 'diff' ? 'Compare' : `Run on the ${mode}`),
    );
    if (doing) disableKeepingFocus(go);
    const view = viewOf(d.scenario.kind)({ detail: d, mode, notRunYet, notComparedYet });
    element.replaceChildren(
      heading(d),
      ...(state.errorUntilNextAction ? [problem(state.errorUntilNextAction)] : []),
      h(
        'div',
        { class: 'bar' },
        chooser('World', 'world', state.index?.worlds ?? [], state.world, (v) => (state.world = v)),
        chooser('As', 'as', state.index?.people ?? [], state.person, (v) => (state.person = v)),
        modes,
        ...(staticCopy ? [] : [h('span', { class: 'spacer' }), go]),
      ),
      h('section', { class: 'canvas', 'aria-label': 'Canvas' }, view),
      ...(staticCopy ? [] : [tryPanel(d, mode)]),
    );
  }

  async function select(id: string): Promise<void> {
    const ask = ++latestAsk;
    const stale = () => ask !== latestAsk;
    if (state.id !== id) {
      state.mode = null;
      state.errorUntilNextAction = null;
    }
    const showsAnother = state.detail !== null && state.detail.scenario.id !== id;
    if (showsAnother) state.detail = null;
    state.id = id;
    rememberInUrl();
    hooks.chosen();
    if (!state.detail) render();
    try {
      const d = await api<DetailWithTries>(`/api/scenario?id=${encodeURIComponent(id)}`);
      if (stale()) return;
      state.detail = d;
      state.errorUntilNextAction = null;
    } catch (e) {
      if (stale()) return;
      state.detail = null;
      state.errorUntilNextAction = (e as Error).message;
    }
    render();
  }

  async function busyWithChosen(words: string, work: (id: string) => Promise<void>): Promise<void> {
    const id = state.id;
    if (!id || state.busyByScenario.has(id)) return;
    state.busyByScenario.set(id, words);
    state.errorUntilNextAction = null;
    say(words);
    render();
    try {
      await work(id);
    } catch (e) {
      if (state.id === id) state.errorUntilNextAction = (e as Error).message;
    } finally {
      state.busyByScenario.delete(id);
      if (state.id === id) render();
    }
  }

  async function run(side: Side): Promise<void> {
    await busyWithChosen(`Running on the ${side}…`, async (id) => {
      const o = await api<Observation>('/api/run', { id, side, world: state.world, person: state.person });
      if (state.id !== id || state.detail?.scenario.id !== id) return;
      state.detail[side] = o;
      state.mode = side;
      rememberInUrl();
      say(`Ran on the ${side}.`);
    });
  }

  async function compare(): Promise<void> {
    await busyWithChosen('Comparing…', async (id) => {
      const answer = await api<CompareAnswer>('/api/compare', {
        id,
        world: state.world,
        person: state.person,
      });
      if (!answer.entry) throw new Error(whyNotCompared(answer));
      if (state.id === id) {
        state.mode = 'diff';
        rememberInUrl();
        await select(id);
      }
      await hooks.compared();
      const c = state.id === id ? state.detail?.comparison : null;
      if (c) say(`Compared: ${verdictWords(c.verdict)}`);
    });
  }

  return { element, select };
}
