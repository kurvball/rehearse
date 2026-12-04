export const BINDING = '__rehearseRecorded';

export const SHOWS_ITS_ACCESSIBILITY_TREE = '--enable-blink-features=ComputedAccessibilityInfo';

export type Seen =
  | { kind: 'click'; role: string; name: string }
  | { kind: 'text'; role: string; name: string; value: string | null; secret: boolean }
  | { kind: 'choice'; role: string; name: string; value: string }
  | {
      kind: 'key';
      key: string;
      code: string;
      control: boolean;
      alt: boolean;
      shift: boolean;
      meta: boolean;
      inField: boolean;
      multiline: boolean;
      choosing: boolean;
    };

export function listenAsThePersonActs(binding: string): void {
  if (window !== window.top) return;
  type Accessible = Element & { computedRole?: string | null; computedName?: string | null };
  const send = (seen: Seen): void => {
    const call = (window as unknown as Record<string, ((s: Seen) => Promise<void>) | undefined>)[binding];
    void call?.(seen);
  };
  const ACTS = new Set([
    'button',
    'link',
    'checkbox',
    'radio',
    'switch',
    'tab',
    'menuitem',
    'menuitemcheckbox',
    'menuitemradio',
    'option',
    'treeitem',
    'combobox',
    'textbox',
    'searchbox',
    'spinbutton',
    'slider',
    'gridcell',
    'cell',
    'row',
    'columnheader',
    'rowheader',
  ]);
  const NAMELESS = new Set(['', 'generic', 'none', 'presentation']);
  const NOT_TEXT = new Set([
    'checkbox',
    'radio',
    'button',
    'submit',
    'reset',
    'image',
    'file',
    'color',
    'range',
  ]);
  const roleOf = (el: Element): string => {
    const role = (el as Accessible).computedRole ?? '';
    return role === 'image' ? 'img' : role;
  };
  const nameOf = (el: Element): string => ((el as Accessible).computedName ?? '').replace(/\s+/g, ' ').trim();
  const said = (el: Element) => ({ role: roleOf(el), name: nameOf(el) });
  const takesText = (el: Element | null): el is HTMLElement =>
    el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLInputElement && !NOT_TEXT.has(el.type)) ||
    (el instanceof HTMLElement && el.isContentEditable);
  const isSecret = (el: Element | null): boolean => el instanceof HTMLInputElement && el.type === 'password';
  const targetOf = (event: Event): Element | null => {
    const first = event.composedPath()[0];
    return first instanceof Element ? first : null;
  };
  const up = (el: Element): Element | null => {
    if (el.parentElement) return el.parentElement;
    const root = el.getRootNode();
    return root instanceof ShadowRoot ? root.host : null;
  };
  let forwardedTo: Element | null = null;
  window.addEventListener(
    'click',
    (event) => {
      const target = targetOf(event);
      if (forwardedTo && target === forwardedTo) {
        forwardedTo = null;
        return;
      }
      if (!event.isTrusted || event.detail === 0 || !target) return;
      const label = target.closest('label');
      const control = label?.control ?? null;
      const el = control && control !== target ? control : target;
      if (el !== target) forwardedTo = el;
      if (takesText(el) || el instanceof HTMLSelectElement) return;
      for (let at: Element | null = el; at && at !== document.body; at = up(at))
        if (ACTS.has(roleOf(at))) {
          if (!takesText(at) && !(at instanceof HTMLSelectElement)) send({ kind: 'click', ...said(at) });
          return;
        }
      if (getComputedStyle(el).cursor !== 'pointer') return;
      for (let at: Element | null = el; at && at !== document.body; at = up(at)) {
        const it = said(at);
        if (it.name && !NAMELESS.has(it.role)) {
          send({ kind: 'click', ...it });
          return;
        }
      }
      send({ kind: 'click', role: '', name: '' });
    },
    true,
  );
  window.addEventListener(
    'input',
    (event) => {
      const el = targetOf(event);
      if (!takesText(el)) return;
      const secret = isSecret(el);
      const value =
        el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value : el.innerText;
      send({ kind: 'text', ...said(el), secret, value: secret ? null : value });
    },
    true,
  );
  window.addEventListener(
    'change',
    (event) => {
      const el = targetOf(event);
      if (el instanceof HTMLSelectElement)
        send({ kind: 'choice', ...said(el), value: el.selectedOptions[0]?.label ?? '' });
    },
    true,
  );
  window.addEventListener(
    'keydown',
    (event) => {
      if (!event.isTrusted || event.repeat || event.isComposing) return;
      const el = targetOf(event);
      if (isSecret(el) && event.key.length === 1) return;
      send({
        kind: 'key',
        key: event.key,
        code: event.code,
        control: event.ctrlKey,
        alt: event.altKey,
        shift: event.shiftKey,
        meta: event.metaKey,
        inField: takesText(el),
        multiline: el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable),
        choosing: el instanceof HTMLSelectElement,
      });
    },
    true,
  );
}
