import {
  calm,
  openPage,
  pickedIn,
  picks,
  stepWords,
  treeOf,
  type OpenedPage,
  type Step,
} from '../drive/index.ts';
import { RehearseError, usage } from '../errors.ts';
import type { Manifest } from '../manifest/index.ts';
import { scrubDeep } from '../people/index.ts';
import type { FlowHead, Taken } from './flow.ts';
import { BINDING, listenAsThePersonActs, SHOWS_ITS_ACCESSIBILITY_TREE, type Seen } from './page.ts';
import { Taking } from './taking.ts';

export interface Watching {
  service: string | null;
  world: string | null;
  as: string | null;
  start: string | null;
  devtoolsPort: number | null;
  progress: (line: string) => void;
}

export interface Watched {
  head: Omit<FlowHead, 'name'>;
  taken: Taken[];
  notes: string[];
}

const MOST_WORDS_SEEN = 2_000;

const words = (v: unknown): v is string => typeof v === 'string' && v.length <= MOST_WORDS_SEEN;
const yesOrNo = (v: unknown): v is boolean => typeof v === 'boolean';

function seenOf(v: unknown): Seen | null {
  const s = v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  if (!s) return null;
  if (s.kind === 'key')
    return words(s.key) &&
      words(s.code) &&
      [s.control, s.alt, s.shift, s.meta, s.inField, s.multiline, s.choosing].every(yesOrNo)
      ? (s as Seen)
      : null;
  if (!words(s.role) || !words(s.name)) return null;
  if (s.kind === 'click') return s as Seen;
  if (s.kind === 'choice') return words(s.value) ? (s as Seen) : null;
  if (s.kind === 'text')
    return yesOrNo(s.secret) && (s.value === null || words(s.value)) ? (s as Seen) : null;
  return null;
}

const ANOTHER_PAGE =
  'What you did in another tab or window was left out: a flow drives one page. Record it as a flow of its own.';

const toldWords = (s: Step): string => {
  if (s.fill !== undefined) return `fill “${s.fill}”${s.role ? ` (${s.role})` : ''}`;
  if (s.type !== undefined) return 'type';
  return stepWords(s);
};

function untilClosedOrInterrupted(opened: OpenedPage): Promise<void> {
  const others = process.rawListeners('SIGINT') as ((...args: unknown[]) => void)[];
  process.removeAllListeners('SIGINT');
  return new Promise((resolve) => {
    let over = false;
    const done = (): void => {
      if (over) return;
      over = true;
      process.removeListener('SIGINT', done);
      for (const listener of others) process.on('SIGINT', listener);
      resolve();
    };
    process.once('SIGINT', done);
    opened.page.once('close', done);
    opened.browser.once('disconnected', done);
  });
}

export async function recordAPerson(m: Manifest, checkout: string, w: Watching): Promise<Watched> {
  const name = w.service ?? m.scenarios.flows.service ?? m.defaults.service;
  const svc = name ? m.services[name] : undefined;
  if (!svc)
    throw new RehearseError(
      'no_service',
      name
        ? `There is no service “${name}”: there is ${Object.keys(m.services).join(', ') || 'none'}.`
        : 'There is no service to record: name one with --service.',
    );
  if (svc.drive)
    throw usage(
      `${svc.name} is driven through its own driver, so Rehearse can’t open it in a browser to record you: drive it with \`rehearse drive\`, then write the walk with \`rehearse record <file> --from-drive\`.`,
    );
  const world = w.world ?? m.defaults.world;
  let recording = false;
  let queue: Promise<void> = Promise.resolve();
  let waiting = 0;
  let opened: OpenedPage | null = null;
  let before: string | null = null;
  let elsewhere = false;
  const taking = new Taking(
    (named, role) => (opened ? picks(opened.page, named, role) : Promise.resolve('none')),
    (step) => w.progress(`  ${toldWords(step)}`),
    (named, role) => (before === null ? null : pickedIn(before, named, role)),
  );
  const lookAgainWhenIdle = async (): Promise<void> => {
    waiting -= 1;
    if (waiting === 0 && opened) before = await treeOf(opened.page).catch(() => before);
  };
  opened = await openPage(
    m,
    checkout,
    { service: svc.name, world, as: w.as ?? undefined, start: w.start ?? undefined },
    {
      headless: w.devtoolsPort !== null,
      args: [
        SHOWS_ITS_ACCESSIBILITY_TREE,
        ...(w.devtoolsPort !== null ? [`--remote-debugging-port=${w.devtoolsPort}`] : []),
      ],
      progress: w.progress,
      prepare: async (context) => {
        await context.exposeBinding(BINDING, (source, given: unknown) => {
          const seen = seenOf(given);
          if (!recording || !seen) return;
          if (source.page !== opened?.page) {
            elsewhere = true;
            return;
          }
          waiting += 1;
          queue = queue
            .then(() => taking.take(seen))
            .catch(() => undefined)
            .then(lookAgainWhenIdle)
            .catch(() => undefined);
        });
        await context.addInitScript(listenAsThePersonActs, BINDING);
      },
    },
  );
  const page = opened.page;
  try {
    if (!(await page.evaluate(() => 'computedRole' in Element.prototype)))
      throw new RehearseError(
        'no_browser',
        "This Chromium doesn't show the page its accessibility tree, so Rehearse can't name what you do there. Install Playwright's own: `npx playwright-core install chromium`.",
      );
    before = await treeOf(page).catch(() => null);
    page.on('framenavigated', (frame) => {
      if (frame !== page.mainFrame()) return;
      before = null;
      void calm(page).then((tree) => {
        if (waiting === 0) before = tree;
      });
    });
    recording = true;
    w.progress(
      w.devtoolsPort === null
        ? `Recording ${svc.name} at ${opened.url} in a Chromium window. Close it, or press Ctrl-C, to write the flow.`
        : `Recording ${svc.name} at ${opened.url}, headless, open to the DevTools protocol on 127.0.0.1:${w.devtoolsPort}. Close the page to write the flow.`,
    );
    await untilClosedOrInterrupted(opened);
    recording = false;
    await queue;
  } finally {
    await opened.close();
  }
  return {
    head: { service: svc.name, piece: null, start: w.start, world, person: w.as ?? m.defaults.person },
    taken: scrubDeep(taking.taken, opened.tokens),
    notes: [...taking.notes, ...(elsewhere ? [ANOTHER_PAGE] : [])],
  };
}
