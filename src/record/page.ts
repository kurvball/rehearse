import type { BecameSecret, SecretsInPage } from '../drive/index.ts';
import type { KeySeen } from './keys.ts';

export const BINDING = '__rehearseRecorded';

export const SHOWS_ITS_ACCESSIBILITY_TREE = '--enable-blink-features=ComputedAccessibilityInfo';

export type Seen =
  | { kind: 'click'; role: string; name: string; nameNote?: string }
  | {
      kind: 'text';
      field: string;
      role: string;
      name: string;
      nameNote?: string;
      identities: string[];
      plain: boolean;
      secret: boolean;
      value: string | null;
      secretTyped?: string;
      long?: boolean;
    }
  | {
      kind: 'choice';
      field: string;
      role: string;
      name: string;
      nameNote?: string;
      identities: string[];
      secret: boolean;
      value: string;
      repeated: boolean;
      several: boolean;
    }
  | ({ kind: 'secret' } & BecameSecret)
  | { kind: 'unseen' }
  | { kind: 'frame'; name: string; nameNote?: string }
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
  const CONTROLS = new Set(['BUTTON', 'A', 'SELECT', 'SUMMARY']);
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
  const roleOf = (el: Element): string => {
    const role = (el as Accessible).computedRole ?? '';
    return role === 'image' ? 'img' : role;
  };
  const nameOf = (el: Element): string => ((el as Accessible).computedName ?? '').replace(/\s+/g, ' ').trim();
  const said = (el: Element) => ({ role: roleOf(el), name: nameOf(el) });
  const nativeText = (el: Element | null): el is HTMLInputElement | HTMLTextAreaElement =>
    el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !NOT_TEXT.has(el.type));
  const editable = (el: Element | null): boolean =>
    nativeText(el) ||
    (el instanceof HTMLElement && el.isContentEditable) ||
    ['textbox', 'searchbox', 'combobox', 'spinbutton'].includes(el?.getAttribute('role') ?? '');
  const acts = (el: Element): boolean => {
    const role = roleOf(el);
    return ACTS.has(role) || (CELLS.has(role) && el.hasAttribute('tabindex'));
  };
  const aControl = (el: Element): boolean =>
    CONTROLS.has(el.tagName) || (el instanceof HTMLInputElement && NOT_TEXT.has(el.type)) || acts(el);
  const targetOf = (event: Event): Element | null => {
    const first = event.composedPath()[0];
    return first instanceof Element ? first : null;
  };
  const up = (el: Element): Element | null => {
    if (el.parentElement) return el.parentElement;
    const root = el.getRootNode();
    return root instanceof ShadowRoot ? root.host : null;
  };
  const NAMED_KEYS = new Set([
    'Enter',
    'Escape',
    'Tab',
    'Backspace',
    'Delete',
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    'Home',
    'End',
    'PageUp',
    'PageDown',
    ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`),
  ]);
  const typesACharacter = (event: KeyboardEvent): boolean =>
    event.key.length === 1 && !event.metaKey && (!event.ctrlKey || event.altKey);
  secrets?.onSecret((became) => send({ kind: 'secret', ...became }));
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
      if (nativeText(el) || el instanceof HTMLSelectElement) return;
      for (let at: Element | null = el; at && at !== document.body; at = up(at))
        if (acts(at)) {
          if (!nativeText(at) && !(at instanceof HTMLSelectElement)) send({ kind: 'click', ...said(at) });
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
      if (el instanceof HTMLSelectElement || (el instanceof HTMLInputElement && NOT_TEXT.has(el.type)))
        return;
      if (!nativeText(el) || !secrets) {
        send({ kind: 'unseen' });
        return;
      }
      const looked = secrets.lookAt(el);
      const plain = looked.typed === 'shown';
      send({
        kind: 'text',
        field: looked.key ?? '',
        ...said(el),
        identities: looked.identities,
        plain,
        secret: looked.typed === 'password',
        value: plain ? el.value : null,
        ...(looked.typed === 'password' && el.value && { secretTyped: el.value }),
      });
    },
    true,
  );
  window.addEventListener(
    'change',
    (event) => {
      const el = targetOf(event);
      if (!(el instanceof HTMLSelectElement)) return;
      const chosen = el.selectedOptions[0];
      const looked = secrets?.lookAt(el);
      const secret = !looked || looked.typed === 'password';
      send({
        kind: 'choice',
        field: looked?.key ?? '',
        ...said(el),
        identities: looked?.identities ?? [],
        secret,
        value: secret ? '' : (chosen?.label ?? ''),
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
      const spaceOnAControl = event.key === ' ' && el !== null && aControl(el);
      if (typesACharacter(event) && !spaceOnAControl) {
        if (!nativeText(el)) send({ kind: 'unseen' });
        return;
      }
      if (editable(el) && !event.ctrlKey && !event.metaKey && !NAMED_KEYS.has(event.key)) return;
      send({
        kind: 'key',
        key: event.key,
        code: event.code,
        control: event.ctrlKey,
        alt: event.altKey,
        shift: event.shiftKey,
        meta: event.metaKey,
        inField: editable(el),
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
