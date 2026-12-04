import type { BrowserContext, Locator, Page } from 'playwright-core';

export const HIDDEN_VALUE = '‹secret›';

export const TREE_WITHHELD = '‹withheld: Rehearse could not read which fields hold secrets on this page›';

export const SECRET_AUTOCOMPLETE: readonly string[] = [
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
const DROPPED_BY_THE_TREE = /[\u200b\u00ad]/g;
const TAB = 9;
const NEW_LINE = 10;
const RETURN = 13;

const holdsControl = (value: string): boolean =>
  [...value].some((ch) => {
    const code = ch.charCodeAt(0);
    return (
      (code < 32 && code !== TAB && code !== NEW_LINE && code !== RETURN) || (code >= 127 && code <= 159)
    );
  });
const WORDS_APART = '(?:\\s|\\\\n|\\\\t|\\\\r)+';

interface PageMemory {
  rehearseWasSecret?: WeakSet<Element>;
  rehearseSecretValues?: Set<string>;
  rehearseLatestSecretValues?: Map<Element, string>;
}

const remembered = new WeakMap<Page, Set<string>>();

export const rememberSecretFields = async (context: BrowserContext): Promise<void> => {
  await context.addInitScript((secretTokens: readonly string[]) => {
    const memory = window as unknown as PageMemory;
    const seen = new WeakSet<Element>();
    const values = new Set<string>();
    const latest = new Map<Element, string>();
    memory.rehearseWasSecret = seen;
    memory.rehearseSecretValues = values;
    memory.rehearseLatestSecretValues = latest;
    const isPassword = (el: unknown): el is HTMLInputElement =>
      el instanceof HTMLInputElement && el.type === 'password';
    const secretField = (event: Event): HTMLInputElement | HTMLTextAreaElement | null => {
      const target = event.composedPath()[0];
      if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return null;
      const tokens = (target.getAttribute('autocomplete') ?? '').toLowerCase().split(/\s+/);
      return isPassword(target) || tokens.some((t) => secretTokens.includes(t)) ? target : null;
    };
    document.addEventListener(
      'input',
      (event) => {
        const field = secretField(event);
        if (!field) return;
        if (field.value) latest.set(field, field.value);
        else latest.delete(field);
      },
      true,
    );
    document.addEventListener(
      'change',
      (event) => {
        const field = secretField(event);
        if (!field?.value) return;
        values.add(field.value);
        latest.set(field, field.value);
      },
      true,
    );
    new MutationObserver((records) => {
      for (const r of records)
        if (r.type === 'attributes' && (r.oldValue ?? '').toLowerCase() === 'password') {
          seen.add(r.target as Element);
          const value = (r.target as HTMLInputElement).value;
          if (value) values.add(value);
        }
    }).observe(document, {
      subtree: true,
      attributes: true,
      attributeFilter: ['type'],
      attributeOldValue: true,
    });
  }, SECRET_AUTOCOMPLETE);
};

async function secretValuesOn(page: Page): Promise<string[] | null> {
  try {
    return await page.evaluate((autocomplete) => {
      const memory = window as unknown as PageMemory;
      const fields: Element[] = [];
      const visit = (node: Document | ShadowRoot) => {
        for (const el of Array.from(node.querySelectorAll('*'))) {
          if (el.matches('input, textarea, select')) fields.push(el);
          if (el.shadowRoot) visit(el.shadowRoot);
        }
      };
      visit(document);
      const values: string[] = [
        ...(memory.rehearseSecretValues ?? []),
        ...(memory.rehearseLatestSecretValues?.values() ?? []),
      ];
      for (const el of fields) {
        const style = getComputedStyle(el) as CSSStyleDeclaration & { webkitTextSecurity?: string };
        const tokens = (el.getAttribute('autocomplete') ?? '').toLowerCase().split(/\s+/);
        const secret =
          (el instanceof HTMLInputElement && el.type === 'password') ||
          memory.rehearseWasSecret?.has(el) === true ||
          tokens.some((t) => autocomplete.includes(t)) ||
          (style.webkitTextSecurity ?? 'none') !== 'none' ||
          /text-security/i.test(style.fontFamily);
        if (!secret) continue;
        if (el instanceof HTMLSelectElement)
          for (const o of Array.from(el.selectedOptions))
            values.push(o.text, o.value, o.label, o.getAttribute('aria-label') ?? '');
        else values.push((el as HTMLInputElement).value);
      }
      return values.filter((v) => v.trim().length > 0);
    }, SECRET_AUTOCOMPLETE);
  } catch {
    return null;
  }
}

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function patternOf(value: string): RegExp | null {
  const words = value.split(/[\s ]+/).filter(Boolean);
  if (words.length === 0) return null;
  const forms = (word: string) =>
    `(?:${[
      ...new Set([
        word,
        JSON.stringify(word).slice(1, -1),
        word.replace(/'/g, "''"),
        JSON.stringify(word).slice(1, -1).replace(/'/g, "''"),
      ]),
    ]
      .map(escaped)
      .join('|')})`;
  const body = words.map(forms).join(WORDS_APART);
  return new RegExp(words.join(' ').length < SHORT ? `(?<![\\w])${body}(?![\\w])` : body, 'g');
}

const patternsOf = (values: readonly string[]): RegExp[] =>
  [...new Set(values.flatMap((v) => [v, v.replace(DROPPED_BY_THE_TREE, '')]))]
    .sort((a, b) => b.length - a.length)
    .flatMap((v) => patternOf(v) ?? []);

const hiddenIn = (text: string, patterns: readonly RegExp[]): string =>
  patterns.reduce((out, p) => out.replace(p, HIDDEN_VALUE), text);

const LINE = /^(\s*-\s+'?)([\w/-]+)(.*)$/;

function hiddenInRest(rest: string, patterns: readonly RegExp[]): string {
  let out = '';
  let i = 0;
  while (i < rest.length) {
    const c = rest[i]!;
    if (c === '"') {
      let j = i + 1;
      while (j < rest.length && rest[j] !== '"') j += rest[j] === '\\' ? 2 : 1;
      out += `"${hiddenIn(rest.slice(i + 1, j), patterns)}"`;
      i = j + 1;
    } else if (c === '[') {
      const j = rest.indexOf(']', i);
      const end = j === -1 ? rest.length : j + 1;
      out += rest.slice(i, end);
      i = end;
    } else if (rest.startsWith(': ', i)) {
      return `${out}: ${hiddenIn(rest.slice(i + 2), patterns)}`;
    } else {
      out += c;
      i += 1;
    }
  }
  return out;
}

export function withValuesHidden(tree: string, values: readonly string[]): string {
  const patterns = patternsOf(values);
  if (patterns.length === 0) return tree;
  return tree
    .split('\n')
    .map((line) => {
      const m = LINE.exec(line);
      return m ? `${m[1]}${m[2]}${hiddenInRest(m[3]!, patterns)}` : hiddenIn(line, patterns);
    })
    .join('\n');
}

async function valuesKnownOn(page: Page): Promise<string[] | null> {
  const now = await secretValuesOn(page);
  if (now === null) return null;
  const known = remembered.get(page) ?? new Set<string>();
  for (const v of now) known.add(v);
  remembered.set(page, known);
  return [...known];
}

export async function secretsHidden<T extends string | null>(
  scope: Locator,
  take: () => Promise<T>,
): Promise<T> {
  const page = scope.page();
  const before = await valuesKnownOn(page);
  const tree = await take();
  const after = await valuesKnownOn(page);
  if (tree === null) return tree;
  if (before === null || after === null) return TREE_WITHHELD as T;
  const values = [...before, ...after];
  if (values.some(holdsControl)) return TREE_WITHHELD as T;
  return withValuesHidden(tree, values) as T;
}

export async function noteSecretsOn(page: Page): Promise<void> {
  await valuesKnownOn(page);
}

export const secretValuesNow = (page: Page): Promise<string[] | null> => secretValuesOn(page);

export const hiddenInWords = (words: string, values: readonly string[]): string =>
  values.some(holdsControl) ? TREE_WITHHELD : hiddenIn(words, patternsOf(values));

export async function secretsHiddenInWords(page: Page, words: string): Promise<string> {
  const values = await valuesKnownOn(page);
  if (values === null || values.some(holdsControl)) return TREE_WITHHELD;
  return hiddenIn(words, patternsOf(values));
}
