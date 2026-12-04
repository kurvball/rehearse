import { fileUrl } from '../../client/index.ts';
import { h, redrawKeepingFocus, type Observation } from '../../primitives/index.ts';
import type { View } from './context.ts';
import { differencesOrCompare, markLinesNotIn, sideObs } from './parts.ts';

interface StepSeen {
  n: number;
  step: Record<string, string>;
  ok: boolean;
  says: string | null;
  tree: string | null;
  screenshot: string | null;
}

const stepWords = (s: Record<string, string>): string =>
  s.open !== undefined
    ? `Open ${s.open}`
    : s.click !== undefined
      ? `Click “${s.click}”`
      : s.fill !== undefined
        ? `Fill “${s.fill}” with “${s.with ?? ''}”`
        : s.type !== undefined
          ? `Type “${s.type}”`
          : s.key !== undefined
            ? `Press ${s.key}`
            : `Look at “${s.snapshot}”`;

const chosenStepByScenario = new Map<string, number>();

const screenshotAfterStep = (o: Observation | null, n: number): string | null =>
  o?.artifacts?.find((a) => a.kind === 'screenshot' && a.label === `step ${n}`)?.path ?? null;

const stepsOf = (o: Observation | null): StepSeen[] =>
  ((o?.observed as { steps?: StepSeen[] } | null)?.steps ?? []) as StepSeen[];

export const flowView: View = (ctx) => {
  const side = ctx.mode === 'diff' ? 'head' : ctx.mode;
  const o = sideObs(ctx, side);
  if (!o) return ctx.notRunYet(side);
  const steps = stepsOf(o);
  const base = stepsOf(ctx.detail.base);
  const id = ctx.detail.scenario.id;
  const box = h('div', {});
  const said = (o.observed as { said?: string | null } | null)?.said;
  const render = () => {
    const at = Math.min(chosenStepByScenario.get(id) ?? steps.length - 1, steps.length - 1);
    const step = steps[at];
    const list = h(
      'ol',
      {},
      steps.map((s, i) =>
        h(
          'li',
          {},
          h(
            'button',
            {
              type: 'button',
              'aria-current': i === at ? 'true' : 'false',
              'data-key': `step ${i}`,
              class: ctx.mode === 'diff' && base[i]?.tree !== s.tree ? 'changed' : null,
              onclick: () => {
                chosenStepByScenario.set(id, i);
                render();
              },
            },
            h('span', { class: 'n' }, String(s.n)),
            h('span', { class: s.ok ? null : 'bad' }, stepWords(s.step)),
          ),
        ),
      ),
    );
    const shot = step ? screenshotAfterStep(o, step.n) : null;
    const right = !step
      ? h('p', { class: 'note' }, 'No steps ran.')
      : ctx.mode === 'diff'
        ? h(
            'div',
            { class: 'split' },
            h(
              'div',
              {},
              h('h3', {}, 'On the base'),
              base[at]
                ? markLinesNotIn(base[at]!.tree ?? '', step.tree ?? '', 'out')
                : h('p', { class: 'note' }, 'The base has no such step.'),
            ),
            h(
              'div',
              {},
              h('h3', {}, 'On the head'),
              markLinesNotIn(step.tree ?? '', base[at]?.tree ?? '', 'in'),
            ),
          )
        : h(
            'div',
            {},
            step.says ? h('p', { class: 'error' }, step.says) : null,
            h('h3', {}, `After step ${step.n}`),
            h('pre', {}, step.tree ?? ''),
            shot
              ? h('img', {
                  class: 'shot',
                  src: fileUrl(shot),
                  alt: `The screen after step ${step.n}`,
                })
              : null,
          );
    redrawKeepingFocus(box, () =>
      box.replaceChildren(
        ctx.mode === 'diff' ? differencesOrCompare(ctx) : h('span'),
        said ? h('p', { class: 'note' }, said) : h('span'),
        h('div', { class: 'steps' }, list, right),
      ),
    );
  };
  render();
  return box;
};
