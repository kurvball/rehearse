export const SECRETS = 'rehearse.secrets';

export type Typed = 'shown' | 'password' | 'unseen';

export interface Looked {
  key: string | null;
  typed: Typed;
  identities: string[];
  choice: boolean;
}

export interface BecameSecret {
  key: string;
  identities: string[];
}

export interface SecretsInPage {
  isSecret(el: Element): boolean;
  isPlain(el: Element): boolean;
  keyOf(el: Element): string;
  identitiesOf(el: Element): string[];
  lookAt(el: Element): Looked;
  focused(): Looked;
  recheck(keys: readonly string[]): BecameSecret[];
  secretValueOf(key: string): string | null;
  onSecret(listener: (became: BecameSecret) => void): void;
}

export interface Watching {
  key: string;
  autocomplete: readonly string[];
}

export function watchForSecrets({ key, autocomplete }: Watching): void {
  if (Symbol.for(key) in window) return;
  const PLAIN_TYPES = new Set(['text', 'email', 'search', 'url', 'tel', 'number']);
  const AUTOCOMPLETE = new Set(autocomplete);
  const SAYS_SECRET = /pass|secret|token|pwd/i;
  const SECRET_WORDS = new Set([
    'otp',
    'totp',
    'pin',
    'pincode',
    'nip',
    'key',
    'apikey',
    'cvv',
    'cvv2',
    'cvc',
    'ssn',
    'iban',
    'securitycode',
  ]);
  const SECRET_PHRASES = [
    'security code',
    'verification code',
    'authentication code',
    'recovery code',
    'card number',
  ];
  const secret = new WeakSet<Element>();
  const secretIdentities = new Set<string>();
  const watched = new WeakSet<Node>();
  const keys = new WeakMap<Element, string>();
  const byKey = new Map<string, Element>();
  const listeners: ((became: BecameSecret) => void)[] = [];
  const thisDocument = Math.random().toString(36).slice(2, 10);
  let lastKey = 0;
  const keyOf = (el: Element): string => {
    const known = keys.get(el);
    if (known) return known;
    lastKey += 1;
    const made = `${thisDocument}:${lastKey}`;
    keys.set(el, made);
    byKey.set(made, el);
    return made;
  };
  const tidy = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
  const textOfIds = (el: Element, attribute: string): string => {
    const ids = (el.getAttribute(attribute) ?? '').split(/\s+/).filter(Boolean);
    const root = el.getRootNode() as Document | ShadowRoot;
    return ids.map((id) => root.getElementById?.(id)?.textContent ?? '').join(' ');
  };
  const labelsOf = (el: Element): string => {
    const labels = (el as HTMLInputElement).labels;
    return labels ? [...labels].map((l) => l.textContent ?? '').join(' ') : '';
  };
  const nameOf = (el: Element): string =>
    tidy(
      (el as Element & { computedName?: string | null }).computedName ||
        el.getAttribute('aria-label') ||
        textOfIds(el, 'aria-labelledby') ||
        labelsOf(el) ||
        el.getAttribute('placeholder') ||
        el.getAttribute('title'),
    );
  const identitiesOf = (el: Element): string[] =>
    [
      el.getAttribute('name') && `name:${el.getAttribute('name')}`,
      el.id && `id:${el.id}`,
      nameOf(el) && `label:${nameOf(el).toLowerCase()}`,
    ].filter((i): i is string => Boolean(i));
  const wordsIn = (said: string): string[] =>
    said
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
  const saysSecret = (el: Element): boolean => {
    const said = [
      el.getAttribute('name'),
      el.id,
      el.getAttribute('aria-label'),
      textOfIds(el, 'aria-labelledby'),
      el.getAttribute('placeholder'),
      el.getAttribute('title'),
      labelsOf(el),
      (el as Element & { computedName?: string | null }).computedName,
    ]
      .filter(Boolean)
      .join(' ');
    const words = wordsIn(said);
    const phrase = words.join(' ');
    return (
      SAYS_SECRET.test(said) ||
      words.some((w) => SECRET_WORDS.has(w)) ||
      SECRET_PHRASES.some((p) => phrase.includes(p))
    );
  };
  const takesText = (el: Element): boolean =>
    el.tagName === 'TEXTAREA' ||
    el.tagName === 'INPUT' ||
    (el as HTMLElement).isContentEditable === true ||
    ['textbox', 'searchbox', 'combobox', 'spinbutton'].includes(el.getAttribute('role') ?? '');
  const masked = (el: Element): boolean => {
    const view = el.ownerDocument.defaultView;
    if (!view) return false;
    const style = view.getComputedStyle(el);
    const security = style.getPropertyValue('-webkit-text-security');
    return (Boolean(security) && security !== 'none') || /text-security/i.test(style.fontFamily);
  };
  const looksSecret = (el: Element): boolean =>
    (el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'password') ||
    (el.getAttribute('autocomplete') ?? '')
      .toLowerCase()
      .split(/\s+/)
      .some((t) => AUTOCOMPLETE.has(t)) ||
    (takesText(el) &&
      (masked(el) || saysSecret(el) || identitiesOf(el).some((i) => secretIdentities.has(i))));
  const mark = (el: Element): void => {
    if (secret.has(el) || !looksSecret(el)) return;
    secret.add(el);
    const identities = identitiesOf(el);
    for (const i of identities) secretIdentities.add(i);
    const became = { key: keyOf(el), identities };
    for (const listener of listeners) listener(became);
  };
  const markForGood = (el: Element): void => {
    if (!(el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'password'))
      for (const i of identitiesOf(el)) secretIdentities.add(i);
    mark(el);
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
  let recheckWaiting = false;
  const recheckAll = (): void => {
    recheckWaiting = false;
    for (const el of byKey.values()) mark(el);
  };
  const recheckSoon = (): void => {
    if (recheckWaiting) return;
    recheckWaiting = true;
    queueMicrotask(recheckAll);
  };
  const watch = (root: Document | ShadowRoot): void => {
    if (watched.has(root)) return;
    watched.add(root);
    new MutationObserver((records) => {
      recheckSoon();
      for (const r of records) {
        if (r.type === 'attributes' && r.target instanceof Element) {
          if (r.attributeName === 'type' && r.oldValue?.toLowerCase() === 'password') markForGood(r.target);
          else mark(r.target);
        }
        for (const added of r.addedNodes) if (added instanceof Element) scan(added);
      }
    }).observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeOldValue: true,
      attributeFilter: [
        'type',
        'autocomplete',
        'name',
        'id',
        'aria-label',
        'aria-labelledby',
        'placeholder',
        'title',
        'class',
        'style',
      ],
    });
    scan(root);
  };
  const isSecret = (el: Element): boolean => {
    mark(el);
    return secret.has(el);
  };
  const isPlain = (el: Element): boolean =>
    ((el.tagName === 'INPUT' && PLAIN_TYPES.has((el as HTMLInputElement).type)) ||
      el.tagName === 'TEXTAREA') &&
    !isSecret(el);
  const lookAt = (el: Element): Looked => ({
    key: keyOf(el),
    typed: isSecret(el) ? 'password' : isPlain(el) || el.tagName === 'SELECT' ? 'shown' : 'unseen',
    identities: identitiesOf(el),
    choice: el.tagName === 'SELECT',
  });
  const nothing: Looked = { key: null, typed: 'unseen', identities: [], choice: false };
  const focused = (): Looked => {
    let el: Element | null = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    if (!el || el === document.body || el === document.documentElement) return nothing;
    if (el.tagName === 'IFRAME' || el.tagName === 'FRAME') {
      try {
        const inner = (el as HTMLIFrameElement).contentWindow as unknown as Record<
          symbol,
          { focused(): Looked } | undefined
        > | null;
        return inner?.[Symbol.for(key)]?.focused() ?? nothing;
      } catch {
        return nothing;
      }
    }
    return lookAt(el);
  };
  const recheck = (wanted: readonly string[]): BecameSecret[] =>
    wanted.flatMap((k) => {
      const el = byKey.get(k);
      return el && isSecret(el) ? [{ key: k, identities: identitiesOf(el) }] : [];
    });
  const watchPath = (event: Event): void => {
    for (const node of event.composedPath()) if (node instanceof ShadowRoot) watch(node);
  };
  for (const type of ['pointerdown', 'focusin', 'keydown']) window.addEventListener(type, watchPath, true);
  for (const type of ['focusout', 'load', 'transitionend', 'animationend'])
    window.addEventListener(type, recheckSoon, true);
  window.addEventListener('pagehide', recheckAll, true);
  watch(document);
  Object.defineProperty(window, Symbol.for(key), {
    value: {
      isSecret,
      isPlain,
      keyOf,
      identitiesOf,
      lookAt,
      focused,
      recheck,
      secretValueOf: (wanted: string) => {
        const el = byKey.get(wanted);
        return el && isSecret(el) && 'value' in el && typeof el.value === 'string' && el.value
          ? el.value
          : null;
      },
      onSecret: (listener: (became: BecameSecret) => void) => listeners.push(listener),
    },
  });
}
