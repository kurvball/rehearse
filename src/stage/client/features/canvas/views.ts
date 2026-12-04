import { callView } from './call.ts';
import type { View } from './context.ts';
import { fileView } from './file.ts';
import { flowView } from './flow.ts';
import { kindToCome, observedAsKept } from './observed.ts';
import { pieceView } from './piece.ts';

const views = new Map<string, View>([
  ['call', callView],
  ['file', fileView],
  ['piece', pieceView],
  ['flow', flowView],
  ...['job', 'agent', 'plan'].map((kind): [string, View] => [kind, kindToCome(kind)]),
]);

export function registerView(kind: string, view: View): void {
  views.set(kind, view);
}

export const viewOf = (kind: string): View => views.get(kind) ?? observedAsKept;
