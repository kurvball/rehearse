import path from 'node:path';
import type { CDPSession, Frame, Page } from 'playwright-core';
import {
  findNamed,
  hiddenInWords,
  namedIn,
  openPage,
  SECRETS,
  secretValueOf,
  secretValuesNow,
  treeOf,
  type OpenedPage,
  type Step,
} from '../drive/index.ts';
import { messagesIn } from '../inbox/index.ts';
import { INBOX, type Manifest } from '../manifest/index.ts';
import { scrub, scrubDeep } from '../people/index.ts';
import { listenAsThePersonActs, seenOf, SHOWS_ITS_ACCESSIBILITY_TREE, type Seen } from '../record/index.ts';
import { runningServices } from '../services/index.ts';
import type { Side, TryEvent } from './events.ts';
import {
  pointedAtOf,
  pointedOn,
  POINTED,
  POINTING,
  pointWhenAsked,
  quoteOf,
  setArmed,
  type PointedAt,
} from './point.ts';
import { Folding, MOVES_FOCUS, Progress } from './progress.ts';

const TRIED = '__rehearseTried';
const LOOK_EVERY_MS = 1_000;
const SETTLE_MS = 300;

export interface SideOpening {
  m: Manifest;
  side: Side;
  checkout: string;
  service: string;
  world: string | null;
  as: string | undefined;
  start: string | undefined;
  steps: readonly Step[];
  headless: boolean;
  devtoolsPort: number | null;
  scale: number | null;
  emit: (event: TryEvent) => void;
  progress: (line: string) => void;
}

export interface Bounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface OpenSide {
  url: string;
  page: Page;
  closed: Promise<void>;
  point(): Promise<void>;
  place(bounds: Bounds): Promise<void>;
  close(): Promise<void>;
}

interface Reading {
  now: Promise<string[] | null>;
  typed: Promise<string | null> | null;
  secretTyped: string | null;
}

const readingOf = (page: Page, seen: Seen): Reading => ({
  now: secretValuesNow(page).catch(() => null),
  typed: seen.kind === 'text' ? secretValueOf(page, seen.field) : null,
  secretTyped: seen.kind === 'text' ? (seen.secretTyped ?? null) : null,
});

export async function openSide(o: SideOpening): Promise<OpenSide> {
  const progress = new Progress(o.steps);
  const folding = new Folding();
  const knownSecrets = new Set<string>();
  let opened: OpenedPage | null = null;
  let cdp: CDPSession | null = null;
  let listening = false;
  let armed = false;
  let queue: Promise<void> = Promise.resolve();
  let lookQueued = false;
  const settling = new Set<NodeJS.Timeout>();
  let looking: NodeJS.Timeout | null = null;
  const emit = (event: TryEvent) => o.emit(scrubDeep(event, opened?.tokens ?? {}));
  const inLine = (work: () => Promise<void>) => {
    queue = queue.then(work).catch(() => undefined);
  };

  const learn = async (reading: Reading): Promise<void> => {
    for (const value of [...((await reading.now) ?? []), await reading.typed, reading.secretTyped])
      if (value) knownSecrets.add(value);
  };
  const hidden = (name: string): string => hiddenInWords(name, [...knownSecrets]);
  const namesHidden = (step: Step): Step => ({
    ...step,
    ...(step.click !== undefined && { click: hidden(step.click) }),
    ...(step.fill !== undefined && { fill: hidden(step.fill) }),
  });

  const look = async (): Promise<void> => {
    if (!listening || !opened || opened.page.isClosed()) return;
    const due = progress.lookingFor();
    if (due.length === 0) return;
    const named = namedIn(await treeOf(opened.page).catch(() => ''));
    for (const { index, step } of due) {
      if (findNamed(named, step.snapshot, step.role ?? null).found === 'none') continue;
      progress.tick(index);
      emit({ v: 1, type: 'step', side: o.side, index, step: o.steps[index]! });
    }
  };
  const lookSoon = (): void => {
    if (lookQueued) return;
    lookQueued = true;
    inLine(async () => {
      lookQueued = false;
      await look();
    });
  };
  const lookAfterSettling = (): void => {
    const timer = setTimeout(() => {
      settling.delete(timer);
      lookSoon();
    }, SETTLE_MS);
    settling.add(timer);
  };

  const acted = async (seen: Seen, reading: Reading): Promise<void> => {
    if (!listening) return;
    await learn(reading);
    const did = folding.didOf(seen);
    if (!did) return;
    await look();
    const index = progress.take(did);
    if (index !== null) emit({ v: 1, type: 'step', side: o.side, index, step: o.steps[index]! });
    else if (did.type === undefined && !(did.key !== undefined && MOVES_FOCUS.has(did.key)))
      emit({ v: 1, type: 'off', side: o.side, step: namesHidden(did) });
    lookAfterSettling();
  };

  const armAll = async (page: Page, to: boolean): Promise<void> => {
    await Promise.all(
      page.frames().map((frame) => frame.evaluate(setArmed, { armed: POINTING, to }).catch(() => undefined)),
    );
  };

  const pointed = async (frame: Frame, at: PointedAt, now: Promise<string[] | null>): Promise<void> => {
    if (!listening || !cdp) return;
    await learn({ now, typed: null, secretTyped: null });
    try {
      const found = await pointedOn(cdp, frame, at);
      const name = hidden(found.name);
      emit({
        v: 1,
        type: 'pointed',
        side: o.side,
        role: found.role,
        name,
        quote: quoteOf({ ...found, name }),
      });
    } catch (error) {
      o.progress(`Rehearse couldn't read what was pointed at on the ${o.side}: ${(error as Error).message}`);
    }
  };

  const mailSeen = new Set<string>();
  const lookForMail = (): void => {
    const inbox = runningServices(o.m.dir).find(
      (r) => r.name === INBOX && path.resolve(r.checkout) === path.resolve(o.checkout),
    );
    if (!inbox?.scratch) return;
    for (const message of messagesIn(inbox.scratch)) {
      if (mailSeen.has(message.id)) continue;
      mailSeen.add(message.id);
      if (listening) emit({ v: 1, type: 'mail', side: o.side, message });
    }
  };

  opened = await openPage(
    o.m,
    o.checkout,
    { service: o.service, world: o.world, as: o.as, start: o.start },
    {
      headless: o.headless,
      ctrlCIsHandled: process.listenerCount('SIGINT') > 0,
      stopIsHandled: process.listenerCount('SIGTERM') > 0,
      args: [
        SHOWS_ITS_ACCESSIBILITY_TREE,
        ...(o.headless ? [] : [`--window-name=Rehearse: the ${o.side}`]),
        ...(o.devtoolsPort === null ? [] : [`--remote-debugging-port=${o.devtoolsPort}`]),
        ...(o.headless && o.scale !== null ? [`--force-device-scale-factor=${o.scale}`] : []),
      ],
      progress: o.progress,
      viewport: o.headless ? undefined : null,
      ...(o.headless && o.scale !== null ? { scale: o.scale } : {}),
      clock: 'real',
      prepare: async (context) => {
        await context.exposeBinding(POINTED, (source, given: unknown) => {
          const at = pointedAtOf(given);
          if (!listening || !at || source.page !== opened?.page) return;
          armed = false;
          void armAll(source.page, false);
          const now = secretValuesNow(source.page).catch(() => null);
          inLine(() => pointed(source.frame, at, now));
        });
        await context.exposeBinding(TRIED, (source, given: unknown) => {
          const seen = seenOf(given);
          if (!listening || !seen || source.page !== opened?.page) return;
          const reading = readingOf(source.page, seen);
          inLine(() => acted(seen, reading));
        });
        await context.addInitScript(pointWhenAsked, { binding: POINTED, armed: POINTING });
        await context.addInitScript(listenAsThePersonActs, { binding: TRIED, secrets: SECRETS });
      },
    },
  );
  const page = opened.page;
  try {
    cdp = await page.context().newCDPSession(page);
    await cdp.send('DOM.getDocument', { depth: 0 });
    await cdp.send('Accessibility.enable');
  } catch (error) {
    await opened.close();
    throw error;
  }
  if (o.m.inbox) lookForMail();
  listening = true;
  looking = setInterval(() => {
    lookSoon();
    if (o.m.inbox) lookForMail();
  }, LOOK_EVERY_MS);
  page.on('framenavigated', (frame) => {
    if (armed) void frame.evaluate(setArmed, { armed: POINTING, to: true }).catch(() => undefined);
  });
  const shown = opened;
  const closed = new Promise<void>((resolve) => {
    page.once('close', () => resolve());
    shown.browser.once('disconnected', () => resolve());
  });
  return {
    url: scrub(shown.url, shown.tokens),
    page,
    closed,
    async place(bounds) {
      const own = await page.context().newCDPSession(page);
      const { targetInfo } = await own.send('Target.getTargetInfo');
      const browser = await shown.browser.newBrowserCDPSession();
      try {
        const { windowId } = await browser.send('Browser.getWindowForTarget', {
          targetId: targetInfo.targetId,
        });
        await browser.send('Browser.setWindowBounds', {
          windowId,
          bounds: { ...bounds, windowState: 'normal' },
        });
      } finally {
        await browser.detach().catch(() => undefined);
        await own.detach().catch(() => undefined);
      }
    },
    async point() {
      armed = true;
      await armAll(page, true);
    },
    async close() {
      listening = false;
      armed = false;
      if (looking) clearInterval(looking);
      for (const timer of settling) clearTimeout(timer);
      settling.clear();
      await queue;
      await shown.close();
    },
  };
}
