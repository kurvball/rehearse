import type { Detail, Mode, Side } from '../../primitives/index.ts';

export interface ViewContext {
  detail: Detail;
  mode: Mode;
  notRunYet(side: Side): HTMLElement;
  notComparedYet(): HTMLElement;
}

export type View = (ctx: ViewContext) => HTMLElement;
