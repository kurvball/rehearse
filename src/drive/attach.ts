import type { Browser, BrowserContext, Page } from 'playwright-core';
import { errorText, RehearseError } from '../errors.ts';
import { errorsOf, FIXED_TIME, playwright, signedIn, type SignIn } from './browser.ts';

const ATTACH_MS = 30_000;
const LOOK_AGAIN_MS = 100;

export interface Attaching {
  signIn: SignIn | null;
  colorScheme?: 'light' | 'dark';
  clock?: 'fixed' | 'real';
  prepare?: (context: BrowserContext) => Promise<void>;
}

export interface Attached {
  browser: Browser;
  page: Page;
  errors: string[];
  close(): Promise<void>;
}

const notAWindow = /^(?:devtools|chrome-extension|chrome):|^about:blank$|^$/;

const windowOf = (browser: Browser): Page | undefined =>
  browser
    .contexts()
    .flatMap((c) => c.pages())
    .find((p) => !notAWindow.test(p.url()));

const firstLineOf = (error: unknown): string => errorText(error).split('\n')[0] ?? '';

export function addressIn(window: string, start: string): string {
  try {
    return new URL(start, window).href;
  } catch {
    throw new RehearseError(
      'usage',
      `The window is at ${window}, where the start ${start} isn't an address.`,
    );
  }
}

export async function attachTo(endpoint: string, how: Attaching): Promise<Attached> {
  const pw = await playwright();
  let browser: Browser;
  try {
    browser = await pw.chromium.connectOverCDP(endpoint, { timeout: ATTACH_MS });
  } catch (error) {
    throw new RehearseError(
      'no_browser',
      `Rehearse couldn't attach to ${endpoint} over the DevTools protocol: ${firstLineOf(error)}`,
    );
  }
  const close = (): Promise<void> => browser.close().catch(() => undefined);
  try {
    const begun = Date.now();
    let page = windowOf(browser);
    while (!page) {
      if (Date.now() - begun > ATTACH_MS)
        throw new RehearseError(
          'no_browser',
          `${endpoint} answers over the DevTools protocol, but it showed no window in ${ATTACH_MS / 1000} seconds.`,
        );
      await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS));
      page = windowOf(browser);
    }
    await page.waitForLoadState('load', { timeout: ATTACH_MS }).catch(() => undefined);
    const context = page.context();
    if (how.signIn?.headers) await context.setExtraHTTPHeaders(how.signIn.headers);
    await signedIn(context, /^https?:/.test(page.url()) ? page.url() : null, how.signIn);
    await how.prepare?.(context);
    if (how.clock !== 'real') await page.clock.setFixedTime(FIXED_TIME);
    await page.emulateMedia({ colorScheme: how.colorScheme ?? 'light', reducedMotion: 'reduce' });
    const errors = errorsOf(page);
    try {
      await page.reload({ waitUntil: 'load', timeout: ATTACH_MS });
    } catch (error) {
      throw new RehearseError('no_browser', `${endpoint}'s window didn't load again: ${firstLineOf(error)}`);
    }
    return { browser, page, errors, close };
  } catch (error) {
    await close();
    throw error;
  }
}
