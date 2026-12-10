import type { Page } from 'playwright-core';
import type { Step } from '../drive/index.ts';
import { RehearseError, usage } from '../errors.ts';
import { checkoutFor, topOf } from '../git/index.ts';
import { withWhatTheyName, type Manifest } from '../manifest/index.ts';
import { readScenarios } from '../scenarios/index.ts';
import { Channel, SIDES, type Ending, type Side, type SideShown, type TryEvent } from './events.ts';
import { openSide, type OpenSide } from './side.ts';

export interface LiveTryOptions {
  manifest: Manifest;
  scenario?: string | null;
  service?: string | null;
  base?: string | null;
  checkout?: string | null;
  world?: string | null;
  as?: string | null;
  headless?: boolean;
  cwd?: string;
  progress?: (line: string) => void;
}

export interface LiveTry {
  readonly scenario: string | null;
  readonly service: string;
  readonly steps: readonly Step[];
  readonly base: SideShown;
  readonly head: SideShown;
  readonly events: AsyncIterable<TryEvent>;
  readonly ended: Promise<Ending>;
  point(side: Side): Promise<void>;
  stop(): Promise<void>;
}

interface Plan {
  scenario: string | null;
  service: string;
  steps: Step[];
  world: string | null;
  as: string | undefined;
  start: string | undefined;
}

interface FlowSpecRead {
  piece?: string;
  start?: string;
  steps: Step[];
}

async function planOf(m: Manifest, head: string, o: LiveTryOptions): Promise<Plan> {
  let plan: Plan;
  if (o.scenario) {
    const found = (await readScenarios(m, head, ['flow'])).scenarios.find((s) => s.id === o.scenario);
    if (!found)
      throw new RehearseError(
        'no_scenario',
        `There is no flow ${o.scenario} in ${head}: \`rehearse list\` names the scenarios.`,
      );
    const spec = found.spec as FlowSpecRead;
    if (spec.piece)
      throw usage(`${o.scenario} opens a piece, and a live try opens a service: try a flow that names one.`);
    const service = o.service ?? found.service;
    if (!service) throw usage(`${o.scenario} names no service to open: give one with --service.`);
    plan = {
      scenario: found.id,
      service,
      steps: spec.steps,
      world: o.world ?? found.world,
      as: o.as ?? found.person ?? undefined,
      start: spec.start,
    };
  } else {
    const service = o.service ?? m.scenarios.flows.service ?? m.defaults.service;
    if (!service) throw usage('There is no service to try: name a flow, or a service with --service.');
    plan = {
      scenario: null,
      service,
      steps: [],
      world: o.world ?? m.defaults.world,
      as: o.as ?? undefined,
      start: undefined,
    };
  }
  const svc = m.services[plan.service];
  if (!svc)
    throw new RehearseError(
      'service',
      `There is no service “${plan.service}”: there is ${Object.keys(m.services).join(', ') || 'none'}.`,
    );
  if (svc.drive)
    throw usage(
      `${svc.name} is driven through its own driver, so Rehearse can't open it in a browser for a live try.`,
    );
  if (svc.attach)
    throw usage(
      `${svc.name} shows its own window, which Rehearse attaches to, so it can't be tried live yet: walk it with \`rehearse drive\`.`,
    );
  for (const name of withWhatTheyName(m, [svc.name])) {
    const port = m.services[name]?.port;
    if (typeof port === 'number')
      throw new RehearseError(
        'service',
        `${name} listens on port ${port}, so the base and the head can't both be up: give it port: auto to try them side by side.`,
      );
  }
  return plan;
}

async function sideBySide(sides: Record<Side, OpenSide>): Promise<void> {
  const area = await sides.base.page.evaluate(() => ({
    left: (screen as Screen & { availLeft?: number }).availLeft ?? 0,
    top: (screen as Screen & { availTop?: number }).availTop ?? 0,
    width: screen.availWidth,
    height: screen.availHeight,
  }));
  const width = Math.floor(area.width / 2);
  for (const [i, side] of SIDES.entries())
    await sides[side]
      .place({ left: area.left + i * width, top: area.top, width, height: area.height })
      .catch(() => undefined);
}

export interface ForTests {
  devtools?: Record<Side, number>;
  scale?: number;
}

export async function openLiveTry(
  o: LiveTryOptions,
  forTests: ForTests = {},
): Promise<{ live: LiveTry; pages: Record<Side, Page> }> {
  const m = o.manifest;
  const cwd = o.cwd ?? process.cwd();
  const progress = o.progress ?? (() => undefined);
  const headless = forTests.devtools ? true : (o.headless ?? false);
  const head = o.checkout ?? m.checkout ?? topOf(m.dir) ?? m.dir;
  const plan = await planOf(m, head, o);
  const baseRef = o.base ?? m.base;
  const base = await checkoutFor(m, head, baseRef, progress, [head], cwd);
  const checkouts: Record<Side, { path: string; ref: string | null }> = {
    base,
    head: { path: head, ref: null },
  };

  const channel = new Channel<TryEvent>();
  const early: TryEvent[] = [];
  let ready = false;
  const emit = (event: TryEvent) => (ready ? channel.push(event) : early.push(event));
  const opened: Partial<Record<Side, OpenSide>> = {};
  try {
    for (const side of SIDES)
      opened[side] = await openSide({
        m,
        side,
        checkout: checkouts[side].path,
        service: plan.service,
        world: plan.world,
        as: plan.as,
        start: plan.start,
        steps: plan.steps,
        headless,
        devtoolsPort: forTests.devtools?.[side] ?? null,
        scale: forTests.scale ?? null,
        emit,
        progress,
      });
  } catch (error) {
    for (const side of SIDES) await opened[side]?.close().catch(() => undefined);
    throw error;
  }
  const sides = opened as Record<Side, OpenSide>;
  if (!headless) await sideBySide(sides).catch(() => undefined);

  const shown = (side: Side): SideShown => ({
    url: sides[side].url,
    checkout: checkouts[side].path,
    ref: checkouts[side].ref,
  });
  let ending: Promise<Ending> | null = null;
  const end = (why: Ending, side: Side | null, says: string): Promise<Ending> =>
    (ending ??= (async () => {
      for (const each of SIDES) await sides[each].close().catch(() => undefined);
      channel.push({ v: 1, type: 'ended', why, side, says });
      channel.close();
      return why;
    })());
  let ended!: (why: Ending) => void;
  const endedAs = new Promise<Ending>((resolve) => (ended = resolve));
  for (const side of SIDES)
    void sides[side].closed.then(() => end('closed', side, `The ${side}'s window was closed.`).then(ended));

  channel.push({
    v: 1,
    type: 'ready',
    scenario: plan.scenario,
    service: plan.service,
    steps: plan.steps,
    base: shown('base'),
    head: shown('head'),
  });
  ready = true;
  for (const event of early.splice(0)) channel.push(event);

  const live: LiveTry = {
    scenario: plan.scenario,
    service: plan.service,
    steps: plan.steps,
    base: shown('base'),
    head: shown('head'),
    events: channel,
    ended: endedAs,
    async point(side) {
      if (ending) throw new RehearseError('usage', 'The try has ended, so there is nothing to point at.');
      await sides[side].point();
    },
    async stop() {
      ended(await end('stopped', null, 'The try was stopped.'));
    },
  };
  return { live, pages: { base: sides.base.page, head: sides.head.page } };
}

export async function startLiveTry(o: LiveTryOptions): Promise<LiveTry> {
  return (await openLiveTry(o)).live;
}
