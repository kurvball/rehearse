import {
  calm,
  HIDDEN_VALUE,
  hiddenInWords,
  secretValueOf,
  secretValuesNow,
  TREE_WITHHELD,
  keptText,
  openPage,
  pickedIn,
  picks,
  recheckNow,
  SECRETS,
  startWithoutTokens,
  stepWords,
  treeOf,
  type OpenedPage,
  type Step,
} from '../drive/index.ts';
import { RehearseError, usage } from '../errors.ts';
import type { Manifest } from '../manifest/index.ts';
import { scrubDeep } from '../people/index.ts';
import {
  NAME_HELD_NOTE,
  NAME_UNCHECKED_NOTE,
  TOKEN_NOTE,
  TRIMMED_NOTE,
  UNSEEN,
  type FlowHead,
  type Taken,
} from './flow.ts';
import { BINDING, listenAsThePersonActs, SHOWS_ITS_ACCESSIBILITY_TREE, type Seen } from './page.ts';
import { Taking, type PickerBefore } from './taking.ts';

export interface Interrupts {
  hold(): Promise<void>;
  release(): void;
}

export interface Watching {
  service: string | null;
  world: string | null;
  as: string | null;
  start: string | null;
  devtoolsPort: number | null;
  interrupts: Interrupts;
  progress: (line: string) => void;
}

export interface Watched {
  head: Omit<FlowHead, 'name'>;
  taken: Taken[];
  notes: string[];
}

const MOST_WORDS_SEEN = 2_000;
const MOST_TEXT_SEEN = 100_000;
const LONGER_THAN_A_NAME = 121;

const isText = (v: unknown): v is string => typeof v === 'string';
const words = (v: unknown): v is string => isText(v) && v.length <= MOST_WORDS_SEEN;
const yesOrNo = (v: unknown): v is boolean => typeof v === 'boolean';
const isField = (v: unknown): v is string => isText(v) && v.length <= MOST_WORDS_SEEN;
const isIdentities = (v: unknown): v is string[] => Array.isArray(v) && v.every(words);

function roleAndName(s: Record<string, unknown>): { role: string; name: string } | null {
  if (!words(s.role) || !isText(s.name)) return null;
  return { role: s.role, name: s.name.slice(0, MOST_TEXT_SEEN) };
}

export function seenOf(v: unknown): Seen | null {
  const s = v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  if (!s) return null;
  if (s.kind === 'unseen') return { kind: 'unseen' };
  if (s.kind === 'secret')
    return isField(s.key) && isIdentities(s.identities)
      ? { kind: 'secret', key: s.key, identities: s.identities }
      : null;
  if (s.kind === 'frame')
    return isText(s.name) ? { kind: 'frame', name: s.name.slice(0, MOST_TEXT_SEEN) } : null;
  if (s.kind === 'key')
    return words(s.key) &&
      words(s.code) &&
      [s.control, s.alt, s.shift, s.meta, s.inField, s.multiline, s.choosing].every(yesOrNo)
      ? (s as Seen)
      : null;
  const it = roleAndName(s);
  if (!it) return null;
  if (s.kind === 'click') return { kind: 'click', ...it };
  if (
    s.kind === 'choice' &&
    isField(s.field) &&
    isIdentities(s.identities) &&
    yesOrNo(s.secret) &&
    isText(s.value) &&
    yesOrNo(s.repeated) &&
    yesOrNo(s.several)
  )
    return {
      kind: 'choice',
      field: s.field,
      ...it,
      identities: s.identities,
      secret: s.secret,
      value: s.secret ? '' : s.value,
      repeated: s.repeated,
      several: s.several,
    };
  if (
    s.kind !== 'text' ||
    !isField(s.field) ||
    !isIdentities(s.identities) ||
    !yesOrNo(s.secret) ||
    !yesOrNo(s.plain) ||
    (s.value !== null && !isText(s.value))
  )
    return null;
  const long = isText(s.value) && s.value.length > MOST_TEXT_SEEN;
  return {
    kind: 'text',
    field: s.field,
    ...it,
    identities: s.identities,
    plain: s.plain && !s.secret,
    secret: s.secret,
    value: long || s.secret || !s.plain ? null : s.value,
    ...(long && { long: true }),
    ...(isText(s.secretTyped) && s.secretTyped && { secretTyped: s.secretTyped }),
  };
}

const withoutWhatWasTyped = (seen: Seen): Seen => {
  if (seen.kind !== 'text') return seen;
  const { secretTyped: _secretTyped, ...rest } = seen;
  return rest;
};

const EDITS_OR_MOVES_THE_CARET = new Set([
  'Backspace',
  'Delete',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown',
]);

const onlyEdits = (seen: Seen): boolean =>
  seen.kind === 'key' && seen.inField && EDITS_OR_MOVES_THE_CARET.has(seen.key);

const ANOTHER_PAGE =
  'What you did in another tab or window was left out: a flow drives one page. Record it as a flow of its own.';

const toldWords = (s: Step): string => {
  const said =
    s.fill !== undefined
      ? `fill “${s.fill}”${s.role ? ` (${s.role})` : ''}`
      : s.type !== undefined
        ? 'type'
        : stepWords(s);
  const name = s.click ?? s.fill ?? s.snapshot ?? '';
  return name.includes(HIDDEN_VALUE)
    ? `${said}: its name held a secret value, so edit it before the flow runs`
    : said;
};

async function namedSafely(seen: Seen, hidden: Promise<string | null> | null): Promise<Seen> {
  if (!('name' in seen)) return seen;
  const cut = (name: string) => name.slice(0, LONGER_THAN_A_NAME);
  const name = hidden ? await hidden : seen.name;
  if (name === null || name === TREE_WITHHELD)
    return { ...seen, name: cut(seen.name), nameNote: NAME_UNCHECKED_NOTE } as Seen;
  if (name === seen.name) return { ...seen, name: cut(name) } as Seen;
  return { ...seen, name: cut(name), nameNote: NAME_HELD_NOTE } as Seen;
}

export function interruptsUntilWritten(): Interrupts {
  let others: ((...args: unknown[]) => void)[] = [];
  let held = false;
  let interrupted: () => void = () => undefined;
  const first = new Promise<void>((resolve) => (interrupted = resolve));
  const listener = (): void => interrupted();
  return {
    hold() {
      if (!held) {
        held = true;
        others = process.rawListeners('SIGINT') as ((...args: unknown[]) => void)[];
        process.removeAllListeners('SIGINT');
        process.on('SIGINT', listener);
      }
      return first;
    },
    release() {
      if (!held) return;
      held = false;
      process.removeListener('SIGINT', listener);
      for (const other of others) process.on('SIGINT', other);
    },
  };
}

function untilClosedOrInterrupted(opened: OpenedPage, interrupted: Promise<void>): Promise<void> {
  return new Promise((resolve) => {
    void interrupted.then(() => resolve());
    opened.page.once('close', () => resolve());
    opened.browser.once('disconnected', () => resolve());
  });
}

function kept(taken: Taken, tokens: Readonly<Record<string, string>>, person: string | null): Taken {
  const { step } = taken;
  const typed = step.with ?? step.type;
  if (typed === undefined) return taken;
  const it = keptText(typed, tokens, person, step.with !== undefined);
  if (it === null)
    return {
      step: step.with !== undefined ? { ...step, with: UNSEEN } : { ...step, type: UNSEEN },
      note: [taken.note, TOKEN_NOTE].filter(Boolean).join(' '),
    };
  return {
    ...taken,
    step: step.with !== undefined ? { ...step, with: it.text } : { ...step, type: it.text },
    fillsIn: it.fillsIn,
  };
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
  if (svc.drive || svc.attach)
    throw usage(
      `${svc.name} ${svc.drive ? 'is driven through its own driver' : 'shows its own window, which Rehearse attaches to'}, so Rehearse can’t open it in a browser to record you: drive it with \`rehearse drive\`, then write the walk with \`rehearse record <file> --from-drive\`.`,
    );
  const world = w.world ?? m.defaults.world;
  const person = w.as ?? m.defaults.person;
  let recording = false;
  let queue: Promise<void> = Promise.resolve();
  let waiting = 0;
  let opened: OpenedPage | null = null;
  let before: string | null = null;
  let elsewhere = false;
  const taking = new Taking(
    (named, role) => (opened ? picks(opened.page, named, role) : Promise.resolve('none')),
    (step) => w.progress(`  ${toldWords(step)}`),
  );
  const knownSecrets = new Set<string>();
  const typedSecrets = new Map<string, string[]>();
  const namesHidden = async (seen: Seen, read: Promise<string[] | null>): Promise<string | null> => {
    if (!('name' in seen)) return null;
    const now = await read;
    if (now === null) return null;
    if (seen.kind !== 'text') for (const value of now) knownSecrets.add(value);
    const typedElsewhere = [...typedSecrets]
      .filter(([field]) => seen.kind !== 'text' || field !== seen.field)
      .flatMap(([, values]) => values);
    return hiddenInWords(seen.name, [...knownSecrets, ...now, ...typedElsewhere]);
  };
  const keepTyped = async (seen: Seen, typed: Promise<string | null> | null): Promise<void> => {
    const readAfter = typed ? await typed : null;
    const values = [...new Set([seen.kind === 'text' ? seen.secretTyped : null, readAfter])].filter(
      (v): v is string => Boolean(v),
    );
    if (values.length && seen.kind === 'text') typedSecrets.set(seen.field, values);
    if (seen.kind === 'text' || seen.kind === 'unseen' || onlyEdits(seen)) return;
    for (const held of typedSecrets.values()) for (const v of held) knownSecrets.add(v);
  };
  const beforeNow = (): PickerBefore => {
    const tree = before;
    return (named, role) => (tree === null ? null : pickedIn(tree, named, role));
  };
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
          if (seen?.kind === 'secret') {
            queue = queue.then(() => taking.take(seen)).catch(() => undefined);
            return;
          }
          if (!recording || !seen) return;
          if (source.page !== opened?.page) {
            elsewhere = true;
            return;
          }
          const asItWas = beforeNow();
          const read = 'name' in seen && seen.name ? secretValuesNow(source.page) : null;
          const typed = seen.kind === 'text' ? secretValueOf(source.page, seen.field) : null;
          waiting += 1;
          queue = queue
            .then(async () => {
              await keepTyped(seen, typed);
              const hidden = read ? namesHidden(seen, read) : null;
              await taking.take(await namedSafely(withoutWhatWasTyped(seen), hidden), asItWas);
            })
            .catch(() => undefined)
            .then(lookAgainWhenIdle)
            .catch(() => undefined);
        });
        await context.addInitScript(listenAsThePersonActs, { binding: BINDING, secrets: SECRETS });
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
    const where = startWithoutTokens(opened.url, opened.tokens).start;
    w.progress(
      w.devtoolsPort === null
        ? `Recording ${svc.name} at ${where} in a Chromium window. Close it, or press Ctrl-C, to write the flow.`
        : `Recording ${svc.name} at ${where}, headless, open to the DevTools protocol on 127.0.0.1:${w.devtoolsPort}. Close the page to write the flow.`,
    );
    await untilClosedOrInterrupted(opened, w.interrupts.hold());
    recording = false;
    await queue;
    for (const became of page.isClosed() ? [] : await recheckNow(page, taking.fieldKeys()))
      taking.becameSecret(became.key, became.identities);
    taking.becameSecret(null, []);
  } finally {
    await opened.close();
  }
  const start = w.start === null ? null : startWithoutTokens(w.start, opened.tokens);
  return {
    head: { service: svc.name, piece: null, start: start?.start ?? null, world, person },
    taken: scrubDeep(
      taking.taken.map((t) => kept(t, opened.tokens, person)),
      opened.tokens,
    ),
    notes: scrubDeep(
      [...taking.notes, ...(elsewhere ? [ANOTHER_PAGE] : []), ...(start?.trimmed ? [TRIMMED_NOTE] : [])],
      opened.tokens,
    ),
  };
}
