import { fileUrl, staticCopy } from '../../client/index.ts';
import { h, type Observation } from '../../primitives/index.ts';
import type { View } from './context.ts';
import { differencesOrCompare, failuresOf, markLinesNotIn, pretty, sideObs } from './parts.ts';

interface Output {
  file: string;
  layout: string;
  columns?: string[];
  rows?: string[][];
  lines?: string[];
  json?: unknown;
  entries?: Output[];
}

function outputView(o: Output, other: Output | null): HTMLElement {
  if (o.layout === 'missing') return h('p', { class: 'error' }, `${o.file} wasn't written.`);
  if (o.layout === 'skip') return h('p', { class: 'note' }, 'Not compared: the scenario says to skip it.');
  if (o.rows && o.columns) {
    const columns = o.columns;
    return h(
      'table',
      { class: 'rows' },
      h(
        'thead',
        {},
        h(
          'tr',
          {},
          h('th', {}, '#'),
          columns.map((c) => h('th', {}, c)),
        ),
      ),
      h(
        'tbody',
        {},
        o.rows.map((r, i) =>
          h(
            'tr',
            {},
            h('td', {}, String(i + 1)),
            columns.map((c, j) => {
              const was = other?.rows?.[i]?.[other.columns?.indexOf(c) ?? -1];
              const changed = other !== null && was !== undefined && was !== r[j];
              return h(
                'td',
                { class: changed ? 'changed' : null },
                r[j] ?? '',
                changed ? h('span', { class: 'was' }, `was ${was}`) : null,
              );
            }),
          ),
        ),
      ),
    );
  }
  if (o.entries)
    return h(
      'div',
      {},
      o.entries.map((e) =>
        h(
          'div',
          {},
          h('h3', {}, e.file),
          outputView(e, other?.entries?.find((x) => x.file === e.file) ?? null),
        ),
      ),
    );
  if (o.json !== undefined) return h('pre', {}, pretty(o.json));
  const text = (o.lines ?? []).join('\n');
  const theirs = other?.lines ? other.lines.join('\n') : null;
  return theirs === null ? h('pre', {}, text) : markLinesNotIn(text, theirs, 'in');
}

const outputsOf = (o: Observation | null): Output[] =>
  ((o?.observed as { outputs?: Output[] } | null)?.outputs ?? []) as Output[];

export const fileView: View = (ctx) => {
  const side = ctx.mode === 'diff' ? 'head' : ctx.mode;
  const o = sideObs(ctx, side);
  if (!o) return ctx.notRunYet(side);
  const theirs = ctx.mode === 'diff' ? outputsOf(ctx.detail.base) : null;
  const input = o.artifacts?.find((a) => a.kind === 'input');
  return h(
    'div',
    {},
    ctx.mode === 'diff' ? differencesOrCompare(ctx) : null,
    input
      ? h(
          'p',
          { class: 'note' },
          'Input: ',
          staticCopy
            ? h(
                'a',
                { href: fileUrl(input.path), type: 'text/plain', rel: 'noopener' },
                input.name ?? input.path.split('/').at(-1) ?? input.path,
              )
            : h(
                'a',
                { href: fileUrl(input.path), target: '_blank' },
                input.path.split('/').at(-1) ?? input.path,
              ),
        )
      : null,
    failuresOf(o),
    outputsOf(o).map((out) =>
      h(
        'div',
        {},
        h('h3', {}, ctx.mode === 'diff' ? `${out.file}, on the head, against the base` : out.file),
        outputView(out, theirs ? (theirs.find((x) => x.file === out.file) ?? null) : null),
      ),
    ),
  );
};
