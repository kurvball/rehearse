import type { BrowserContext, Locator } from 'playwright-core';

export const HIDDEN_VALUE = '‹secret›';

export const TREE_WITHHELD = '‹withheld: Rehearse could not read which fields hold secrets on this page›';

const SECRET_AUTOCOMPLETE = [
  'current-password',
  'new-password',
  'one-time-code',
  'cc-number',
  'cc-csc',
  'cc-exp',
  'cc-exp-month',
  'cc-exp-year',
];

const SHORT = 4;

export const rememberSecretFields = async (context: BrowserContext): Promise<void> => {
  await context.addInitScript(() => {
    const seen = new WeakSet<Element>();
    (window as unknown as { rehearseWasSecret?: WeakSet<Element> }).rehearseWasSecret = seen;
    new MutationObserver((records) => {
      for (const r of records)
        if (r.type === 'attributes' && (r.oldValue ?? '').toLowerCase() === 'password')
          seen.add(r.target as Element);
    }).observe(document, {
      subtree: true,
      attributes: true,
      attributeFilter: ['type'],
      attributeOldValue: true,
    });
  });
};

async function secretValuesIn(scope: Locator): Promise<string[] | null> {
  try {
    return await scope.evaluate((root, autocomplete) => {
      const wasSecret = (window as unknown as { rehearseWasSecret?: WeakSet<Element> }).rehearseWasSecret;
      const fields: Element[] = [];
      const visit = (node: Element | ShadowRoot) => {
        if (node instanceof Element && node.matches('input, textarea, select')) fields.push(node);
        for (const el of Array.from(node.querySelectorAll('*'))) {
          if (el.matches('input, textarea, select')) fields.push(el);
          if (el.shadowRoot) visit(el.shadowRoot);
        }
      };
      visit(root);
      const values: string[] = [];
      for (const el of fields) {
        const style = getComputedStyle(el) as CSSStyleDeclaration & { webkitTextSecurity?: string };
        const tokens = (el.getAttribute('autocomplete') ?? '').toLowerCase().split(/\s+/);
        const secret =
          (el instanceof HTMLInputElement && el.type === 'password') ||
          wasSecret?.has(el) === true ||
          tokens.some((t) => autocomplete.includes(t)) ||
          (style.webkitTextSecurity ?? 'none') !== 'none' ||
          /text-security/i.test(style.fontFamily);
        if (!secret) continue;
        if (el instanceof HTMLSelectElement)
          for (const o of Array.from(el.selectedOptions)) values.push(o.text, o.value, o.label);
        else values.push((el as HTMLInputElement).value);
      }
      return values.filter((v) => v.trim().length > 0);
    }, SECRET_AUTOCOMPLETE);
  } catch {
    return null;
  }
}

const spellingsOf = (value: string): string[] => {
  const json = JSON.stringify(value).slice(1, -1);
  return [...new Set([value, json, value.replace(/'/g, "''"), json.replace(/'/g, "''"), value.trim()])]
    .filter((s) => s.length > 0)
    .sort((a, b) => b.length - a.length);
};

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function withValuesHidden(tree: string, values: readonly string[]): string {
  let out = tree;
  for (const value of [...new Set(values)].sort((a, b) => b.length - a.length))
    for (const spelling of spellingsOf(value))
      out =
        spelling.length >= SHORT
          ? out.split(spelling).join(HIDDEN_VALUE)
          : out.replace(new RegExp(`(?<![\\w])${escaped(spelling)}(?![\\w])`, 'g'), HIDDEN_VALUE);
  return out;
}

export async function secretsHidden<T extends string | null>(
  scope: Locator,
  take: () => Promise<T>,
): Promise<T> {
  const before = await secretValuesIn(scope);
  const tree = await take();
  const after = await secretValuesIn(scope);
  if (tree === null) return tree;
  if (before === null || after === null) return TREE_WITHHELD as T;
  return withValuesHidden(tree, [...before, ...after]) as T;
}
