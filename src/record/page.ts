import type { SecretsInPage } from '../drive/index.ts';
import type { KeySeen } from './keys.ts';

export const BINDING = '__rehearseRecorded';

export const SHOWS_ITS_ACCESSIBILITY_TREE = '--enable-blink-features=ComputedAccessibilityInfo';

export type Seen =
  | { kind: 'click'; role: string; name: string }
  | {
      kind: 'text';
      field: number;
      role: string;
      name: string;
      value: string | null;
      secret: boolean;
      long?: boolean;
    }
  | {
      kind: 'choice';
      field: number;
      role: string;
      name: string;
      value: string;
      repeated: boolean;
      several: boolean;
    }
  | { kind: 'unseen' }
  | { kind: 'frame'; name: string }
  | ({ kind: 'key' } & KeySeen);

export interface Listening {
  binding: string;
  secrets: string;
}

export function listenAsThePersonActs({ binding, secrets: secretsKey }: Listening): void {
  if (window !== window.top) return;
  type Accessible = Element & { computedRole?: string | null; computedName?: string | null };
  const send = (seen: Seen): void => {
    const call = (window as unknown as Record<string, ((s: Seen) => Promise<void>) | undefined>)[binding];
    void call?.(seen);
  };
  const secrets = (window as unknown as Record<symbol, SecretsInPage | undefined>)[Symbol.for(secretsKey)];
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
  ]);
  const CELLS = new Set(['cell', 'gridcell', 'row', 'columnheader', 'rowheader']);
  const CONTROLS = new Set(['BUTTON', 'A', 'SELECT', 'SUMMARY', 'INPUT']);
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
    'hidden',
  ]);
  const ids = new WeakMap<Element, number>();
  let lastId = 0;
  const idOf = (el: Element): number => {
    const known = ids.get(el);
    if (known !== undefined) return known;
    lastId += 1;
    ids.set(el, lastId);
    return lastId;
  };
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
  const isSecret = (el: Element): boolean =>
    secrets ? secrets.isSecret(el) : el instanceof HTMLInputElement && el.type === 'password';
  const acts = (el: Element): boolean => {
    const role = roleOf(el);
    return ACTS.has(role) || (CELLS.has(role) && el.hasAttribute('tabindex'));
  };
  const plainPage = (el: Element | null): boolean =>
    !el || el === document.body || el === document.documentElement;
  const aControl = (el: Element): boolean => CONTROLS.has(el.tagName) || acts(el);
  const targetOf = (event: Event): Element | null => {
    const first = event.composedPath()[0];
    return first instanceof Element ? first : null;
  };
  const up = (el: Element): Element | null => {
    if (el.parentElement) return el.parentElement;
    const root = el.getRootNode();
    return root instanceof ShadowRoot ? root.host : null;
  };
  const typesACharacter = (event: KeyboardEvent): boolean =>
    event.key.length === 1 && !event.metaKey && (!event.ctrlKey || event.altKey);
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
        if (acts(at)) {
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
      if (!takesText(el)) {
        if (!(el instanceof HTMLInputElement) && !(el instanceof HTMLSelectElement)) send({ kind: 'unseen' });
        return;
      }
      const secret = isSecret(el);
      const value =
        el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value : el.innerText;
      send({ kind: 'text', field: idOf(el), ...said(el), secret, value: secret ? null : value });
    },
    true,
  );
  window.addEventListener(
    'change',
    (event) => {
      const el = targetOf(event);
      if (!(el instanceof HTMLSelectElement)) return;
      const chosen = el.selectedOptions[0];
      send({
        kind: 'choice',
        field: idOf(el),
        ...said(el),
        value: chosen?.label ?? '',
        repeated: chosen ? [...el.options].filter((o) => o.label === chosen.label).length > 1 : false,
        several: el.selectedOptions.length > 1,
      });
    },
    true,
  );
  window.addEventListener(
    'keydown',
    (event) => {
      if (!event.isTrusted || event.repeat || event.isComposing) return;
      const el = targetOf(event);
      const inField = takesText(el);
      if (inField && isSecret(el) && event.key.length === 1) return;
      if (!inField && !plainPage(el) && el && !aControl(el) && typesACharacter(event)) {
        send({ kind: 'unseen' });
        return;
      }
      send({
        kind: 'key',
        key: event.key,
        code: event.code,
        control: event.ctrlKey,
        alt: event.altKey,
        shift: event.shiftKey,
        meta: event.metaKey,
        inField,
        multiline: el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable),
        choosing: el instanceof HTMLSelectElement,
      });
    },
    true,
  );
  window.addEventListener('blur', () => {
    const frame = document.activeElement;
    if (frame instanceof HTMLIFrameElement || frame instanceof HTMLFrameElement)
      send({ kind: 'frame', name: nameOf(frame) || frame.getAttribute('title') || '' });
  });
}
