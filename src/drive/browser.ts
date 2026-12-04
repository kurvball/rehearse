import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { Browser, BrowserContext, Locator, Page } from 'playwright-core';
import { RehearseError } from '../errors.ts';
import { fill, fillEnv, type Manifest } from '../manifest/index.ts';
import {
  FAILURE_WORDS,
  stepCommand,
  type Command,
  type DriveResult,
  type Failure,
  type Step,
  type Verb,
} from './grammar.ts';
import { ambiguousWords, findNamed, namedIn, notFoundWords, sameWords, type Named } from './names.ts';

export const ACT_MS = 5_000;
const CALM_MS = 120;
const CALM_LIMIT_MS = 4_000;

export const FIXED_TIME = new Date('2026-01-15T12:00:00.000Z');

type Playwright = typeof import('playwright-core');

let loaded: Playwright | null = null;

async function playwright(): Promise<Playwright> {
  if (loaded) return loaded;
  try {
    loaded = (await import('playwright-core')) as Playwright;
    return loaded;
  } catch {
    throw new RehearseError(
      'no_browser',
      'Rehearse drives a browser with playwright-core, which isn’t installed. Install Rehearse with its optional dependencies, then `npx playwright-core install chromium`.',
    );
  }
}

export async function launch(): Promise<Browser> {
  const pw = await playwright();
  try {
    return await pw.chromium.launch({ headless: true, args: ['--disable-dev-shm-usage'] });
  } catch (error) {
    const said = (error as Error).message.split('\n')[0] ?? '';
    throw new RehearseError(
      'no_browser',
      /Executable doesn't exist|browserType.launch/.test(said)
        ? `Rehearse found no Chromium for Playwright: run \`npx playwright-core install chromium\`. (${said})`
        : `Chromium didn't start: ${said}`,
    );
  }
}

export class Stopped extends Error {
  override name = 'Stopped';
  readonly failure: Exclude<Failure, 'usage'>;
  readonly says: string;
  constructor(failure: Exclude<Failure, 'usage'>, says: string) {
    super(says);
    this.failure = failure;
    this.says = says;
  }
}

export const treeOf = (page: Page): Promise<string> => page.locator('body').ariaSnapshot({ timeout: ACT_MS });

const SECRET_AUTOCOMPLETE = [
  'current-password',
  'new-password',
  'one-time-code',
  'cc-number',
  'cc-csc',
  'cc-exp',
];

export const HIDDEN_VALUE = '‹secret›';

const HELD = /^(\s*- [\w-]+(?: "(?:[^"\\]|\\.)*")?(?: \[[^\]]*\])*): (.+)$/;

async function linesOfSecretFields(scope: Locator): Promise<Set<string>> {
  const lines = new Set<string>();
  const itself = await scope.evaluate((el) => el.matches('input, textarea')).catch(() => false);
  const fields = itself ? [scope] : await scope.locator('input, textarea').all();
  for (const field of fields) {
    const secret = await field
      .evaluate((el, autocomplete) => {
        const input = el as HTMLInputElement;
        const style = getComputedStyle(input) as CSSStyleDeclaration & { webkitTextSecurity?: string };
        return (
          input.type === 'password' ||
          autocomplete.includes((input.autocomplete || '').toLowerCase()) ||
          (style.webkitTextSecurity ?? 'none') !== 'none' ||
          /text-security/i.test(style.fontFamily)
        );
      }, SECRET_AUTOCOMPLETE)
      .catch(() => true);
    if (!secret) continue;
    const own = (await field.ariaSnapshot({ timeout: ACT_MS }).catch(() => '')).split('\n')[0]?.trim() ?? '';
    if (HELD.test(own)) lines.add(own);
  }
  return lines;
}

export async function secretsHidden(scope: Locator, tree: string): Promise<string> {
  const secret = await linesOfSecretFields(scope);
  if (secret.size === 0) return tree;
  return tree
    .split('\n')
    .map((line) => (secret.has(line.trim()) ? line.replace(HELD, `$1: ${HIDDEN_VALUE}`) : line))
    .join('\n');
}

export const seenTree = async (page: Page): Promise<string> =>
  secretsHidden(page.locator('body'), await calm(page));

export async function calm(page: Page): Promise<string> {
  const begun = Date.now();
  let last = await treeOf(page).catch(() => '');
  while (Date.now() - begun < CALM_LIMIT_MS) {
    await new Promise((resolve) => setTimeout(resolve, CALM_MS));
    const now = await treeOf(page).catch(() => '');
    if (now === last) return now;
    last = now;
  }
  return last;
}

async function theOne(page: Page, name: string, role: string | null): Promise<{ named: Named; at: Locator }> {
  const found = findNamed(namedIn(await treeOf(page)), name, role);
  if (found.found === 'none') throw new Stopped('not_found', notFoundWords(name, role, found.near));
  if (found.found === 'many') throw new Stopped('ambiguous', ambiguousWords(name, found.many));
  const { one } = found;
  const at = page.getByRole(one.role as Parameters<Page['getByRole']>[0], { name: one.raw, exact: true });
  const count = await at.count();
  if (count === 1) return { named: one, at };
  if (count === 0) throw new Stopped('not_found', notFoundWords(name, role, []));
  const lines = await Promise.all(
    (await at.all()).map(async (each) =>
      (await secretsHidden(each, await each.ariaSnapshot())).split('\n')[0]!.trim(),
    ),
  );
  throw new Stopped('ambiguous', sameWords(one, lines));
}

const timedOut = (error: unknown): boolean => error instanceof Error && error.name === 'TimeoutError';

const done = (command: Verb, at: number, extra: { file?: string; tree?: string } = {}): DriveResult => ({
  v: 1,
  ok: true,
  command,
  ms: Date.now() - at,
  file: extra.file ?? null,
  tree: extra.tree ?? null,
  driver: 'browser',
});

export const failed = (
  command: Verb | null,
  at: number,
  failure: Failure,
  says: string,
  driver: string | null = 'browser',
): DriveResult => ({
  v: 1,
  ok: false,
  command,
  ms: Date.now() - at,
  failure,
  says,
  driver,
});

export async function act(page: Page, command: Command, at: number = Date.now()): Promise<DriveResult> {
  try {
    switch (command.command) {
      case 'click': {
        const { named, at: target } = await theOne(page, command.name, command.role);
        try {
          await target.click({ timeout: ACT_MS });
        } catch (error) {
          if (timedOut(error)) throw new Stopped('timed_out', FAILURE_WORDS.timed_out(named.name));
          throw error;
        }
        await calm(page);
        return done('click', at);
      }
      case 'fill': {
        const { named, at: target } = await theOne(page, command.name, command.role);
        try {
          await target.fill(command.text, { timeout: ACT_MS });
        } catch (error) {
          if (timedOut(error)) throw new Stopped('timed_out', FAILURE_WORDS.timed_out(named.name));
          throw error;
        }
        await calm(page);
        return done('fill', at);
      }
      case 'type':
        await page.keyboard.type(command.text);
        await calm(page);
        return done('type', at);
      case 'key':
        await page.keyboard.press(command.key);
        await calm(page);
        return done('key', at);
      case 'snapshot': {
        if (command.name === null) return done('snapshot', at, { tree: await seenTree(page) });
        await calm(page);
        const { at: target } = await theOne(page, command.name, command.role);
        return done('snapshot', at, {
          tree: await secretsHidden(target, await target.ariaSnapshot({ timeout: ACT_MS })),
        });
      }
      case 'screenshot': {
        mkdirSync(path.dirname(path.resolve(command.file)), { recursive: true });
        await page.screenshot({ path: command.file });
        return done('screenshot', at, { file: command.file });
      }
      case 'record':
        return failed(
          'record',
          at,
          'usage',
          'Rehearse’s browser doesn’t record video yet: take screenshots instead.',
        );
      case 'start':
      case 'stop':
        return done(command.command, at);
    }
  } catch (error) {
    if (error instanceof Stopped) return failed(command.command, at, error.failure, error.says);
    if (timedOut(error)) return failed(command.command, at, 'timed_out', FAILURE_WORDS.timed_out(null));
    return failed(
      command.command,
      at,
      'crashed',
      `${FAILURE_WORDS.crashed()} ${(error as Error).message.split('\n')[0]}`,
    );
  }
}

export interface SignIn {
  headers?: Record<string, string>;
  storage?: Record<string, string>;
  cookies?: { name: string; value: string; path?: string }[];
}

export async function contextFor(
  browser: Browser,
  url: string | null,
  signIn: SignIn | null,
  colorScheme: 'light' | 'dark' = 'light',
  viewport = { width: 1280, height: 800 },
): Promise<BrowserContext> {
  const context = await browser.newContext({
    viewport,
    colorScheme,
    reducedMotion: 'reduce',
    ...(signIn?.headers && { extraHTTPHeaders: signIn.headers }),
  });
  if (signIn?.cookies?.length && url)
    await context.addCookies(
      signIn.cookies.map((c) => ({
        ...c,
        url: new URL(url).origin,
        ...(c.path && { url: undefined, domain: new URL(url).hostname, path: c.path }),
      })) as Parameters<BrowserContext['addCookies']>[0],
    );
  if (signIn?.storage && Object.keys(signIn.storage).length)
    await context.addInitScript((values: Record<string, string>) => {
      for (const [k, v] of Object.entries(values)) window.localStorage.setItem(k, v);
    }, signIn.storage);
  return context;
}

export function errorsOf(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && !/favicon\.ico/i.test(m.text()))
      errors.push(m.text().split('\n')[0]!.slice(0, 500));
  });
  page.on('pageerror', (e) => errors.push(`${e.name}: ${e.message}`.split('\n')[0]!.slice(0, 500)));
  return errors;
}

export function signInOf(
  m: Manifest,
  person: string | null,
  tokens: Record<string, string>,
): (SignIn & { steps: Step[] }) | null {
  if (!person) return null;
  const p = m.people[person];
  if (!p?.browser) return null;
  const vars = { token: tokens[person] ?? '', person };
  return {
    ...(p.browser.headers && { headers: fillEnv(p.browser.headers, vars) }),
    ...(p.browser.storage && { storage: fillEnv(p.browser.storage, vars) }),
    ...(p.browser.cookies && {
      cookies: p.browser.cookies.map((c) => ({ ...c, value: fill(c.value, vars) })),
    }),
    steps: (p.browser.steps ?? []).map((st) => ({
      ...st,
      ...(st.with !== undefined && { with: fill(st.with, vars) }),
    })),
  };
}

export async function signInBySteps(
  page: Page,
  origin: string,
  steps: readonly Step[],
): Promise<string | null> {
  if (steps.length === 0) return null;
  await page.goto(origin, { waitUntil: 'load', timeout: 30_000 });
  await calm(page);
  for (const [i, step] of steps.entries()) {
    const did = await act(page, stepCommand(step));
    if (!did.ok) return `Signing in stopped at its step ${i + 1}: ${did.says}`;
  }
  return null;
}
