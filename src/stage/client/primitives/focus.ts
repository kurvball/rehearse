import { drawnByKey } from './keyed.ts';

export function redrawKeepingFocus(
  root: HTMLElement,
  draw: () => void,
  whenGone?: () => HTMLElement | null,
): void {
  const was = document.activeElement;
  const inside = was instanceof HTMLElement && root.contains(was);
  const key = inside ? was.dataset.key : undefined;
  const caret =
    was instanceof HTMLTextAreaElement || was instanceof HTMLInputElement
      ? ([was.selectionStart, was.selectionEnd] as const)
      : null;
  const drawn = drawnByKey(draw);
  if (!inside) return;
  const inRoot = (el: HTMLElement | null | undefined) => (el && root.contains(el) ? el : null);
  const again = (key ? drawn.get(key)?.find((el) => root.contains(el)) : undefined) ?? inRoot(whenGone?.());
  if (!again) return;
  again.focus({ preventScroll: true });
  if (
    caret &&
    caret[0] !== null &&
    (again instanceof HTMLTextAreaElement || again instanceof HTMLInputElement)
  )
    again.setSelectionRange(caret[0], caret[1]);
}
