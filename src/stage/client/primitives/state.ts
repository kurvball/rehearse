import type { DetailWithTries, Index, Mode } from './types.ts';

const MODES: readonly string[] = ['base', 'head', 'diff'];
const modeOf = (m: string | null): Mode | null => (m !== null && MODES.includes(m) ? (m as Mode) : null);

const params = new URLSearchParams(location.search);

export const state = {
  index: null as Index | null,
  detail: null as DetailWithTries | null,
  id: params.get('s'),
  mode: modeOf(params.get('m')),
  world: null as string | null,
  person: null as string | null,
  busyByScenario: new Map<string, string>(),
  errorUntilNextAction: null as string | null,
};

export function rememberInUrl(): void {
  const p = new URLSearchParams();
  if (state.id) p.set('s', state.id);
  if (state.mode) p.set('m', state.mode);
  history.replaceState(null, '', `?${p.toString()}`);
}
