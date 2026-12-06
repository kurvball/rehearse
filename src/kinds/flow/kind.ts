import { createHash } from 'node:crypto';
import path from 'node:path';
import type { Browser, Page } from 'playwright-core';
import {
  jsonDifferences,
  noCounts,
  setAsideText,
  textDifferences,
  type AsideCounts as Counts,
  type Difference,
  type Rules,
} from '../../compare/index.ts';
import {
  act,
  addressIn,
  attachTo,
  contextFor,
  driveArgv,
  errorsOf,
  FIXED_TIME,
  launch,
  seenTree,
  signInBySteps,
  signInOf,
  stepCommand,
  stepOf,
  stepWords,
  type Attached,
  type DriveResult,
  type Step,
} from '../../drive/index.ts';
import { errorText } from '../../errors.ts';
import { sh, tail } from '../../exec.ts';
import { fill, hashOf, readYaml } from '../../manifest/index.ts';
import { scrub, scrubDeep } from '../../people/index.ts';
import { readScenarios, registerReader, type Scenario } from '../../scenarios/index.ts';
import { validate } from '../../schema.ts';
import { broken, registerRunner, type Ran, type RunContext } from '../kind.ts';
import type { PieceSpec } from '../piece/kind.ts';
import { startPieceServer } from '../piece/server.ts';
import {
  cwdOf,
  envOf,
  handoverSettled,
  restart,
  restartable,
  stateDir,
  type Running,
} from '../../services/index.ts';
import { applyWorld } from '../../worlds/index.ts';
import { defaultExportOf, LiteralError } from './literal.ts';

export interface FlowSpec {
  name: string;
  service?: string;
  piece?: string;
  start?: string;
  world?: string;
  person?: string;
  covers?: string[];
  steps: Step[];
}

export interface StepSeen {
  n: number;
  step: Step | { open: string };
  ok: boolean;
  says: string | null;
  tree: string | null;
  screenshot: string | null;
}

const refuse = (says: string, line?: number): never => {
  throw Object.assign(new Error(says), { says, ...(line !== undefined && { line }) });
};

function specOf(text: string, file: string): FlowSpec {
  if (/\.ya?ml$/.test(file)) {
    const read = readYaml(text, file);
    const invalid = validate('flow', read.value);
    if (invalid.length) refuse(invalid[0]!.says, read.lineOf(invalid[0]!.at, invalid[0]!.key));
    return read.value as FlowSpec;
  }
  let raw: unknown;
  try {
    raw = defaultExportOf(text);
  } catch (error) {
    refuse(
      `Rehearse reads a flow module’s default export as plain data, and couldn’t: ${error instanceof LiteralError ? error.message : errorText(error)}.`,
    );
  }
  const s = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  if (!s || typeof s.name !== 'string' || !s.name.trim())
    return refuse('A flow module’s default export needs a name.');
  if (!Array.isArray(s.steps) || s.steps.length === 0)
    return refuse('A flow module’s default export needs its steps.');
  let steps: Step[];
  try {
    steps = s.steps.map((x, i) => stepOf(x, i + 1));
  } catch (error) {
    return refuse(errorText(error));
  }
  return {
    name: s.name.trim(),
    steps,
    ...(typeof s.service === 'string' && { service: s.service }),
    ...(typeof s.piece === 'string' && { piece: s.piece }),
    ...(typeof s.start === 'string' && { start: s.start }),
    ...(typeof s.world === 'string' && { world: s.world }),
    ...(typeof s.person === 'string' && { person: s.person }),
    ...(Array.isArray(s.covers) &&
      s.covers.every((c) => typeof c === 'string') && { covers: s.covers as string[] }),
  };
}

registerReader({
  kind: 'flow',
  read(f, text, ctx) {
    const spec = specOf(text, f.file);
    const m = ctx.manifest;
    const service = spec.piece ? null : (spec.service ?? m.scenarios.flows.service ?? m.defaults.service);
    return [
      {
        id: f.file,
        kind: 'flow',
        name: spec.name,
        file: f.file,
        abs: f.abs,
        line: null,
        from: f.from,
        area: ctx.area,
        definition: hashOf({
          service,
          piece: spec.piece ?? null,
          start: spec.start ?? null,
          world: spec.world ?? null,
          person: spec.person ?? null,
          steps: spec.steps,
        }),
        world: spec.world ?? m.defaults.world,
        person: spec.person ?? m.defaults.person,
        service,
        covers: [...f.covers, ...(spec.covers ?? [])],
        spec,
      },
    ];
  },
});

const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
const idOf = (id: string) => createHash('sha256').update(id).digest('hex').slice(0, 12);

async function throughDriver(s: Scenario, ctx: RunContext): Promise<Ran> {
  const spec = s.spec as FlowSpec;
  const m = ctx.manifest;
  const svc = m.services[s.service!]!;
  const running = ctx.running.find((r) => r.name === svc.name)!;
  const cwd = cwdOf(svc, running);
  const env = envOf(m, running);
  const drive = async (argv: string[]): Promise<DriveResult> => {
    const ran = await sh(`${svc.drive} ${argv.map(quote).join(' ')} --json`, { cwd, env, timeoutMs: 60_000 });
    try {
      return {
        v: 1,
        driver: 'service',
        ...(JSON.parse(ran.stdout.trim().split('\n').at(-1) ?? '') as object),
      } as DriveResult;
    } catch {
      return {
        v: 1,
        ok: false,
        command: null,
        ms: ran.ms,
        failure: 'crashed',
        says: `\`${svc.drive}\` answered with no JSON: ${tail(ran.stderr || ran.stdout) || `exit ${ran.code}`}`,
        driver: 'service',
      };
    }
  };
  const steps: StepSeen[] = [];
  const opened = await drive(['snapshot']);
  steps.push({
    n: 1,
    step: { open: spec.start ?? '/' },
    ok: opened.ok,
    says: opened.ok ? null : opened.says,
    tree: opened.ok ? opened.tree : null,
    screenshot: null,
  });
  let ok = opened.ok;
  for (const [i, step] of spec.steps.entries()) {
    if (!ok) break;
    const n = i + 2;
    const command = stepCommand(step);
    if (command.command === 'fill') {
      steps.push({
        n,
        step,
        ok: false,
        says: `${svc.name}'s driver takes no fill step: type into the field instead.`,
        tree: null,
        screenshot: null,
      });
      ok = false;
      break;
    }
    const did = await drive(driveArgv(command));
    let tree: string | null = did.ok ? did.tree : null;
    if (did.ok && command.command !== 'snapshot') {
      const after = await drive(['snapshot']);
      tree = after.ok ? after.tree : null;
    }
    steps.push({ n, step, ok: did.ok, says: did.ok ? null : did.says, tree, screenshot: null });
    ok = did.ok;
  }
  const failedAt = steps.find((x) => !x.ok);
  const person = ctx.as ?? s.person;
  return scrubDeep(
    {
      ok,
      failures: failedAt
        ? [
            {
              step: failedAt.n,
              text: 'open' in failedAt.step ? 'open' : stepWords(failedAt.step),
              expected: 'it does',
              got: failedAt.says,
            },
          ]
        : [],
      observed: {
        kind: 'flow',
        driver: 'service',
        said: person ? `${svc.name}'s driver signs in as no one, so the flow ran without ${person}.` : null,
        steps: steps.map(({ screenshot: _s, ...rest }) => rest),
      },
      artifacts: [],
      broke: null,
    },
    ctx.tokens,
  );
}

async function throughBrowser(s: Scenario, ctx: RunContext, browser: Browser, url: string): Promise<Ran> {
  const spec = s.spec as FlowSpec;
  const signIn = signInOf(ctx.manifest, ctx.as ?? s.person, ctx.tokens);
  const context = await contextFor(browser, url, signIn);
  const page = await context.newPage();
  await page.clock.setFixedTime(FIXED_TIME);
  const errors = errorsOf(page);
  try {
    return await walked(s, ctx, page, errors, {
      open: url,
      signedIn: signIn !== null,
      signingIn:
        signIn?.steps.length && !spec.piece
          ? () => signInBySteps(page, new URL(url).origin, signIn.steps)
          : null,
      attachedTo: null,
    });
  } finally {
    await context.close();
  }
}

async function throughAttached(
  s: Scenario,
  ctx: RunContext,
  endpoint: string,
  homes: Map<string, string>,
): Promise<Ran> {
  const spec = s.spec as FlowSpec;
  const signIn = signInOf(ctx.manifest, ctx.as ?? s.person, ctx.tokens);
  let attached: Attached;
  try {
    attached = await attachTo(endpoint, { signIn });
  } catch (error) {
    return broken('driver', errorText(error));
  }
  const { page } = attached;
  try {
    const home = homes.get(endpoint) ?? page.url();
    homes.set(endpoint, home);
    let open: string | null;
    try {
      open = spec.start ? addressIn(home, spec.start) : home === page.url() ? null : home;
    } catch (error) {
      return broken('driver', errorText(error));
    }
    return await walked(s, ctx, page, attached.errors, {
      open,
      signedIn: signIn !== null,
      signingIn: signIn?.steps.length ? () => signInBySteps(page, null, signIn.steps) : null,
      attachedTo: s.service,
    });
  } finally {
    await attached.close();
  }
}

interface Walking {
  open: string | null;
  signedIn: boolean;
  signingIn: (() => Promise<string | null>) | null;
  attachedTo: string | null;
}

const ATTACHED_SHOT_MS = 5_000;

async function walked(
  s: Scenario,
  ctx: RunContext,
  page: Page,
  errors: string[],
  how: Walking,
): Promise<Ran> {
  const spec = s.spec as FlowSpec;
  const person = ctx.as ?? s.person;
  const steps: StepSeen[] = [];
  const shots = new Map<number, string>();
  const shot = (n: number) => path.join(ctx.keep, `flow-${idOf(s.id)}-${n}.png`);
  let gaveNoShot = false;
  const shoot = async (n: number): Promise<void> => {
    if (gaveNoShot) return;
    try {
      await page.screenshot({ path: shot(n), ...(how.attachedTo && { timeout: ATTACHED_SHOT_MS }) });
      shots.set(n, shot(n));
    } catch (error) {
      if (!how.attachedTo) throw error;
      gaveNoShot = true;
      shots.clear();
    }
  };
  if (how.signingIn) {
    const stopped = await how.signingIn();
    if (stopped) return broken('signIn', scrub(stopped, ctx.tokens));
  }
  let ok = true;
  try {
    if (how.open !== null) await page.goto(how.open, { waitUntil: 'load', timeout: 30_000 });
    const tree = await seenTree(page);
    await shoot(1);
    steps.push({
      n: 1,
      step: { open: spec.start ?? (spec.piece ? `piece ${spec.piece}` : '/') },
      ok: true,
      says: null,
      tree,
      screenshot: null,
    });
  } catch (error) {
    steps.push({
      n: 1,
      step: { open: spec.start ?? '/' },
      ok: false,
      says: `It didn't open: ${errorText(error)}`,
      tree: null,
      screenshot: null,
    });
    ok = false;
  }
  for (const [i, step] of spec.steps.entries()) {
    if (!ok) break;
    const n = i + 2;
    const filled =
      step.with === undefined || step.literal
        ? step
        : { ...step, with: fill(step.with, { token: person ? (ctx.tokens[person] ?? '') : '' }) };
    const did = await act(page, stepCommand(filled));
    const tree = did.ok ? (did.tree ?? (await seenTree(page))) : null;
    if (did.ok) {
      await shoot(n);
    }
    steps.push({ n, step, ok: did.ok, says: did.ok ? null : did.says, tree, screenshot: null });
    ok = did.ok;
  }
  const failedAt = steps.find((x) => !x.ok);
  return scrubDeep(
    {
      ok,
      failures: failedAt
        ? [
            {
              step: failedAt.n,
              text: 'open' in failedAt.step ? 'open' : stepWords(failedAt.step),
              expected: 'it does',
              got: failedAt.says,
            },
          ]
        : [],
      observed: {
        kind: 'flow',
        driver: 'browser',
        said:
          [
            person && !how.signedIn
              ? how.attachedTo
                ? `${person} has no browser sign-in in the manifest, so Rehearse signed no one in: ${how.attachedTo} kept whatever sign-in it had.`
                : `${person} has no browser sign-in in the manifest, so the flow ran signed in as no one.`
              : null,
            gaveNoShot
              ? `${how.attachedTo}'s window gave no screenshot, as a window that isn't shown gives none, so the flow kept none.`
              : null,
          ]
            .filter(Boolean)
            .join(' ') || null,
        steps: steps.map(({ screenshot: _s, ...rest }) => rest),
        errors,
      },
      artifacts: [...shots].map(([n, file]) => ({ kind: 'screenshot', path: file, label: `step ${n}` })),
      broke: null,
    },
    ctx.tokens,
  );
}

async function upAgainWhereTheWorldStarts(
  ctx: RunContext,
  running: Running,
): Promise<{ stopped: Ran } | { signedInAgain: RunContext }> {
  const vars = { ...ctx.variables, ...(ctx.world && { world: ctx.world }) };
  try {
    const why = await restart(ctx.manifest, running, async () => {
      if (ctx.world) await applyWorld(ctx.manifest, ctx.world, 'before', ctx.checkout, vars);
    });
    if (why) return { stopped: broken('driver', why) };
    if (ctx.world) await applyWorld(ctx.manifest, ctx.world, 'add', ctx.checkout, vars);
  } catch (error) {
    return { stopped: broken('world', errorText(error)) };
  }
  try {
    return { signedInAgain: { ...ctx, ...(await ctx.signInAgain()) } };
  } catch (error) {
    return { stopped: broken('signIn', scrub(errorText(error), ctx.tokens)) };
  }
}

const cantBeBroughtUpAfresh = (service: string, afterAnotherFlow: boolean): string =>
  `${service} can't be brought up afresh (it needs a down command, and an up that hands over to a daemon), so this flow started ${afterAnotherFlow ? 'where the last one left the app' : 'with the app as it found it'}.`;

registerRunner({
  kind: 'flow',
  version: 'flow/6',
  services: (s) => (s.service ? [s.service] : []),
  async run(scenarios, asGiven) {
    let ctx = asGiven;
    const out = new Map<string, Ran>();
    let browser: Browser | null = null;
    const pieces = new Map<string, Scenario>();
    const driven = new Set<string>();
    const homes = new Map<string, string>();
    try {
      for (const s of scenarios) {
        const spec = s.spec as FlowSpec;
        const svc = s.service ? ctx.manifest.services[s.service] : undefined;
        if (svc?.drive || (svc?.attach && !spec.piece)) {
          const running = ctx.running.find((r) => r.name === svc.name);
          const afterAnotherFlow = driven.has(svc.name);
          const freshAlready = !afterAnotherFlow && ctx.broughtUpAndUnused.has(svc.name);
          let shared: string | null = null;
          if (running && !freshAlready) {
            await handoverSettled(running);
            if (!restartable(running)) shared = cantBeBroughtUpAfresh(svc.name, afterAnotherFlow);
            else {
              const again = await upAgainWhereTheWorldStarts(ctx, running);
              if ('stopped' in again) {
                out.set(s.id, again.stopped);
                continue;
              }
              ctx = again.signedInAgain;
            }
          }
          driven.add(svc.name);
          const ran = !svc.attach
            ? await throughDriver(s, ctx)
            : running?.url
              ? await throughAttached(s, ctx, running.url, homes)
              : broken('up', `The flow opens ${svc.name}, which isn't up with a URL.`);
          if (shared && ran.observed)
            ran.observed.said = [ran.observed.said, shared]
              .filter((x) => typeof x === 'string' && x)
              .join(' ');
          out.set(s.id, ran);
          continue;
        }
        try {
          browser ??= await launch();
        } catch (error) {
          out.set(s.id, broken('driver', errorText(error)));
          continue;
        }
        if (spec.piece) {
          if (pieces.size === 0)
            for (const p of (await readScenarios(ctx.manifest, ctx.checkout, ['piece'])).scenarios)
              pieces.set(p.id, p);
          const piece = pieces.get(spec.piece);
          const pspec = piece?.spec as PieceSpec | undefined;
          if (!piece || !pspec?.packageDir) {
            out.set(
              s.id,
              broken(
                'runner',
                `The flow opens the piece ${spec.piece}, which isn't in ${ctx.checkout} (or has no package with Vite and React).`,
              ),
            );
            continue;
          }
          let server: Awaited<ReturnType<typeof startPieceServer>>;
          try {
            server = await startPieceServer({
              dir: pspec.packageDir,
              state: stateDir(ctx.manifest.dir),
              config: ctx.manifest.scenarios.pieces.config ?? null,
              styles: ctx.manifest.scenarios.pieces.styles ?? null,
              preview: ctx.manifest.scenarios.pieces.preview ?? null,
              pieces: [{ file: pspec.inPackage, exportName: pspec.exportName }],
              progress: ctx.progress,
            });
          } catch (error) {
            out.set(s.id, broken('runner', errorText(error)));
            continue;
          }
          try {
            out.set(
              s.id,
              await throughBrowser(s, ctx, browser, server.canvas(pspec.inPackage, pspec.exportName)),
            );
          } finally {
            await server.close();
          }
          continue;
        }
        const running = s.service ? ctx.running.find((r) => r.name === s.service) : undefined;
        if (!running?.url) {
          out.set(
            s.id,
            broken('up', `The flow opens ${s.service ?? 'no service'}, which isn't up with a URL.`),
          );
          continue;
        }
        out.set(s.id, await throughBrowser(s, ctx, browser, new URL(spec.start ?? '/', running.url).href));
      }
    } finally {
      await browser?.close();
    }
    return out;
  },
  compare(base, head, rules: Rules, counts: Counts) {
    const a = (base.steps ?? []) as StepSeen[];
    const b = (head.steps ?? []) as StepSeen[];
    const diffs: Difference[] = [];
    if (a.length !== b.length)
      diffs.push({ path: 'steps', base: String(a.length), head: String(b.length), count: 1 });
    for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
      const x = a[i]!;
      const y = b[i]!;
      const label = `step ${y.n} (${'open' in y.step ? `open ${y.step.open}` : stepWords(y.step)})`;
      if (x.ok !== y.ok)
        diffs.push({
          path: label,
          base: x.ok ? 'it does' : (x.says ?? 'it fails'),
          head: y.ok ? 'it does' : (y.says ?? 'it fails'),
          count: 1,
        });
      diffs.push(
        ...textDifferences(
          setAsideText(x.tree ?? '', rules, noCounts()),
          setAsideText(y.tree ?? '', rules, counts),
          label,
        ),
      );
    }
    diffs.push(
      ...jsonDifferences(
        ((base.errors ?? []) as string[]).map((e) => setAsideText(e, rules, noCounts())),
        ((head.errors ?? []) as string[]).map((e) => setAsideText(e, rules, counts)),
        'errors',
      ),
    );
    return diffs;
  },
});
