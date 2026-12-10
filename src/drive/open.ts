import path from 'node:path';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { knowKeys } from '../keys/index.ts';
import { fill, withWhatTheyName, type Manifest } from '../manifest/index.ts';
import { scrub, signIn } from '../people/index.ts';
import { startPieceServer, type PieceServer, type PieceSpec } from '../kinds/index.ts';
import { applyWorld, baseVars } from '../run/index.ts';
import { bringDown, bringUp, runningServices, stateDir, type Running } from '../services/index.ts';
import { copiesFor, rootsOf } from '../repositories/index.ts';
import { readScenarios } from '../scenarios/index.ts';
import {
  calm,
  contextFor,
  errorsOf,
  FIXED_TIME,
  launch,
  signInBySteps,
  signInOf,
  type Launching,
} from './browser.ts';
import { addressIn, attachTo } from './attach.ts';
import { noteSecretsOn, SECRET_AUTOCOMPLETE } from './secrets.ts';
import { SECRETS, watchForSecrets } from './watcher.ts';

export interface Opening {
  service?: string | undefined;
  piece?: string | undefined;
  world: string | null;
  as?: string | undefined;
  start?: string | undefined;
  scheme?: string | undefined;
}

export interface Showing extends Launching {
  prepare?: (context: BrowserContext) => Promise<void>;
  progress?: (line: string) => void;
  viewport?: { width: number; height: number } | null;
  clock?: 'fixed' | 'real';
  scale?: number;
}

export interface OpenedPage {
  page: Page;
  browser: Browser;
  url: string;
  service: string | null;
  tokens: Record<string, string>;
  errors: string[];
  close(): Promise<void>;
}

export async function openPage(
  m: Manifest,
  checkout: string,
  o: Opening,
  showing: Showing = {},
): Promise<OpenedPage> {
  const started: Running[] = [];
  let browser: Browser | null = null;
  let context: BrowserContext | null = null;
  let pieces: PieceServer | null = null;
  const close = async (): Promise<void> => {
    await context?.close().catch(() => undefined);
    await browser?.close().catch(() => undefined);
    await pieces?.close().catch(() => undefined);
    for (const r of started.toReversed()) await bringDown(m, r, showing.progress).catch(() => undefined);
  };
  try {
    let url: string;
    let service: string | null = null;
    let attachAt: string | null = null;
    let tokens: Record<string, string> = {};
    if (o.piece) {
      const piece = (await readScenarios(m, checkout, ['piece'])).scenarios.find((p) => p.id === o.piece);
      const spec = piece?.spec as PieceSpec | undefined;
      if (!piece || !spec?.packageDir) throw new Error(`There is no piece ${o.piece} in ${checkout}.`);
      pieces = await startPieceServer({
        dir: spec.packageDir,
        state: stateDir(m.dir),
        preview: m.scenarios.pieces.preview ?? null,
        styles: m.scenarios.pieces.styles ?? null,
        config: m.scenarios.pieces.config ?? null,
        pieces: [{ file: spec.inPackage, exportName: spec.exportName }],
      });
      url = pieces.canvas(spec.inPackage, spec.exportName);
    } else {
      const name = o.service ?? m.scenarios.flows.service ?? m.defaults.service;
      const svc = name ? m.services[name] : undefined;
      if (!svc) throw new Error(`There is no service to drive: name one with --service.`);
      service = svc.name;
      let running = runningServices(m.dir).filter((r) => path.resolve(r.checkout) === path.resolve(checkout));
      let mine = running.find((r) => r.name === svc.name);
      if (mine) await knowKeys(m, svc);
      else {
        if (o.world) await applyWorld(m, o.world, 'before', checkout, baseVars(m, checkout, running));
        const roots = rootsOf(await copiesFor(m, {}, checkout, showing.progress ?? (() => undefined)));
        for (const named of withWhatTheyName(m, [svc.name])) {
          if (running.some((r) => r.name === named)) continue;
          const r = await bringUp(m, m.services[named]!, checkout, {
            world: o.world,
            real: new Set(),
            vars: baseVars(m, checkout, running),
            roots,
            ...(showing.progress && { progress: showing.progress }),
          });
          started.push(r);
          running = [...running, r];
          if (named === svc.name) mine = r;
        }
        if (o.world) await applyWorld(m, o.world, 'add', checkout, baseVars(m, checkout, running));
      }
      if (!mine) throw new Error(`${svc.name} didn't come up.`);
      if (!mine.url) throw new Error(`${svc.name} has no URL to open.`);
      if (svc.attach) attachAt = mine.url;
      url = new URL(o.start ?? '/', mine.url).href;
      if (m.signIn || Object.values(m.people).some((p) => p.token)) {
        const v = baseVars(m, checkout, running);
        tokens = (await signIn(m, { cwd: checkout, env: {}, fill: (t) => fill(t, v) })).tokens;
      }
    }
    const person = o.as ?? m.defaults.person;
    const signedIn = signInOf(m, person, tokens);
    const colorScheme = o.scheme === 'dark' ? 'dark' : 'light';
    if (attachAt !== null) {
      const attached = await attachTo(attachAt, {
        signIn: signedIn,
        colorScheme,
        clock: showing.clock ?? 'fixed',
        prepare: async (c) => {
          await c.addInitScript(watchForSecrets, { key: SECRETS, autocomplete: [...SECRET_AUTOCOMPLETE] });
          await showing.prepare?.(c);
        },
      });
      browser = attached.browser;
      const { page } = attached;
      if (signedIn?.steps.length) {
        const stopped = await signInBySteps(page, null, signedIn.steps);
        if (stopped) throw new Error(scrub(stopped, tokens));
      }
      if (o.start) await page.goto(addressIn(page.url(), o.start), { waitUntil: 'load', timeout: 30_000 });
      await calm(page);
      await noteSecretsOn(page);
      return { page, browser, url: page.url(), service, tokens, errors: attached.errors, close };
    }
    browser = await launch(showing);
    context = await contextFor(browser, url, signedIn, colorScheme, showing.viewport, showing.scale ?? null);
    await context.addInitScript(watchForSecrets, { key: SECRETS, autocomplete: [...SECRET_AUTOCOMPLETE] });
    await showing.prepare?.(context);
    const page = await context.newPage();
    if (showing.clock !== 'real') await page.clock.setFixedTime(FIXED_TIME);
    const errors = errorsOf(page);
    if (signedIn?.steps.length && !o.piece) {
      const stopped = await signInBySteps(page, new URL(url).origin, signedIn.steps);
      if (stopped) throw new Error(scrub(stopped, tokens));
    }
    await page.goto(url, { waitUntil: 'load', timeout: 30_000 });
    await calm(page);
    await noteSecretsOn(page);
    return { page, browser, url, service, tokens, errors, close };
  } catch (error) {
    await close();
    throw error;
  }
}
