export const SECRETS = 'rehearse.secrets';

export type Typed = 'shown' | 'password' | 'unseen';

export interface SecretsInPage {
  isSecret(el: Element): boolean;
  focused(): Typed;
  watchPath(event: Event): void;
}

export function watchForSecrets(key: string): void {
  const AUTOCOMPLETE = new Set(['current-password', 'new-password', 'one-time-code']);
  const SAYS_SECRET = /pass|secret|token/i;
  const SECRET_WORDS = new Set(['otp', 'pin']);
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
  const CONTROLS = new Set(['BUTTON', 'A', 'SELECT', 'SUMMARY', 'INPUT']);
  const CONTROL_ROLES = new Set([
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
    'listbox',
    'slider',
  ]);
  const secret = new WeakSet<Element>();
  const watched = new WeakSet<Node>();
  const takesText = (el: Element): boolean =>
    el.tagName === 'TEXTAREA' ||
    (el.tagName === 'INPUT' && !NOT_TEXT.has((el as HTMLInputElement).type)) ||
    (el as HTMLElement).isContentEditable === true;
  const wordsIn = (said: string): string[] =>
    said
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .split(/[^a-z0-9]+/);
  const labelsOf = (el: Element): string[] => {
    const labels = (el as HTMLInputElement).labels;
    return labels ? [...labels].map((l) => l.textContent ?? '') : [];
  };
  const saysSecret = (el: Element): boolean => {
    const said = [el.getAttribute('name'), el.id, el.getAttribute('aria-label'), ...labelsOf(el)]
      .filter(Boolean)
      .join(' ');
    return SAYS_SECRET.test(said) || wordsIn(said).some((w) => SECRET_WORDS.has(w));
  };
  const looksSecret = (el: Element): boolean =>
    (el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'password') ||
    (el.getAttribute('autocomplete') ?? '')
      .toLowerCase()
      .split(/\s+/)
      .some((t) => AUTOCOMPLETE.has(t)) ||
    (takesText(el) && saysSecret(el));
  const mark = (el: Element): void => {
    if (!secret.has(el) && looksSecret(el)) secret.add(el);
  };
  const scan = (root: Element | Document | ShadowRoot): void => {
    if (root instanceof Element) {
      mark(root);
      if (root.shadowRoot) watch(root.shadowRoot);
    }
    for (const el of root.querySelectorAll('*')) {
      mark(el);
      if (el.shadowRoot) watch(el.shadowRoot);
    }
  };
  const watch = (root: Document | ShadowRoot): void => {
    if (watched.has(root)) return;
    watched.add(root);
    new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'attributes' && r.target instanceof Element) {
          if (r.attributeName === 'type' && r.oldValue?.toLowerCase() === 'password') secret.add(r.target);
          mark(r.target);
        }
        for (const added of r.addedNodes) if (added instanceof Element) scan(added);
      }
    }).observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeOldValue: true,
      attributeFilter: ['type', 'autocomplete', 'name', 'id', 'aria-label'],
    });
    scan(root);
  };
  const isSecret = (el: Element): boolean => {
    mark(el);
    return secret.has(el);
  };
  const watchPath = (event: Event): void => {
    for (const node of event.composedPath()) if (node instanceof ShadowRoot) watch(node);
  };
  const focused = (): Typed => {
    let el: Element | null = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    if (!el || el === document.body || el === document.documentElement) return 'shown';
    if (el.tagName === 'IFRAME' || el.tagName === 'FRAME') {
      try {
        const inner = (el as HTMLIFrameElement).contentWindow as unknown as Record<
          symbol,
          { focused(): Typed } | undefined
        > | null;
        return inner?.[Symbol.for(key)]?.focused() ?? 'unseen';
      } catch {
        return 'unseen';
      }
    }
    if (takesText(el)) return isSecret(el) ? 'password' : 'shown';
    if (CONTROLS.has(el.tagName) || CONTROL_ROLES.has(el.getAttribute('role') ?? '')) return 'shown';
    return 'unseen';
  };
  for (const type of ['pointerdown', 'focusin', 'keydown']) window.addEventListener(type, watchPath, true);
  watch(document);
  if (!(Symbol.for(key) in window))
    Object.defineProperty(window, Symbol.for(key), { value: { isSecret, focused, watchPath } });
}
