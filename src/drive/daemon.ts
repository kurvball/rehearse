import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { errorText } from '../errors.ts';
import { fill, loadManifest } from '../manifest/index.ts';
import { scrub, scrubDeep, signIn } from '../people/index.ts';
import { startPieceServer, type PieceSpec, type PieceServer } from '../kinds/index.ts';
import { applyWorld, baseVars } from '../run/index.ts';
import { runningServices, bringDown, bringUp, freePort, stateDir, type Running } from '../services/index.ts';
import {
  act,
  calm,
  contextFor,
  errorsOf,
  failed,
  FIXED_TIME,
  launch,
  signInBySteps,
  signInOf,
} from './browser.ts';
import { noteSecretsOn } from './secrets.ts';
import { driveArgv, parseDrive, type Command, type DriveResult } from './grammar.ts';
import { forgetDriving, writeDriving } from './state.ts';
import { readScenarios } from '../scenarios/index.ts';

const { values } = parseArgs({
  options: {
    manifest: { type: 'string' },
    on: { type: 'string' },
    service: { type: 'string' },
    piece: { type: 'string' },
    world: { type: 'string' },
    as: { type: 'string' },
    start: { type: 'string' },
    scheme: { type: 'string' },
  },
  strict: true,
});

const m = loadManifest(values.manifest!);
const checkout = values.on!;
const world = values.world ?? m.defaults.world;
const started: Running[] = [];
let browser: Browser | null = null;
let context: BrowserContext | null = null;
let pieces: PieceServer | null = null;
let page: Page;
let errors: string[] = [];
let tokens: Record<string, string> = {};
const secret = randomBytes(24).toString('hex');

async function open(): Promise<void> {
  let url: string;
  if (values.piece) {
    const piece = (await readScenarios(m, checkout, ['piece'])).scenarios.find((p) => p.id === values.piece);
    const spec = piece?.spec as PieceSpec | undefined;
    if (!piece || !spec?.packageDir) throw new Error(`There is no piece ${values.piece} in ${checkout}.`);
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
    const name = values.service ?? m.scenarios.flows.service ?? m.defaults.service;
    const svc = name ? m.services[name] : undefined;
    if (!svc) throw new Error(`There is no service to drive: name one with --service.`);
    let running = runningServices(m.dir).filter((r) => path.resolve(r.checkout) === path.resolve(checkout));
    let mine = running.find((r) => r.name === svc.name);
    if (!mine) {
      if (world) await applyWorld(m, world, 'before', checkout, baseVars(m, checkout, running));
      mine = await bringUp(m, svc, checkout, {
        world,
        real: new Set(),
        vars: baseVars(m, checkout, running),
      });
      started.push(mine);
      running = [...running, mine];
      if (world) await applyWorld(m, world, 'add', checkout, baseVars(m, checkout, running));
    }
    if (!mine.url) throw new Error(`${svc.name} has no URL to open.`);
    url = new URL(values.start ?? '/', mine.url).href;
    if (m.signIn || Object.values(m.people).some((p) => p.token)) {
      const v = baseVars(m, checkout, running);
      tokens = (await signIn(m, { cwd: checkout, env: {}, fill: (t) => fill(t, v) })).tokens;
    }
  }
  const person = values.as ?? m.defaults.person;
  const signedIn = signInOf(m, person, tokens);
  browser = await launch();
  context = await contextFor(browser, url, signedIn, values.scheme === 'dark' ? 'dark' : 'light');
  page = await context.newPage();
  await page.clock.setFixedTime(FIXED_TIME);
  errors = errorsOf(page);
  if (signedIn?.steps.length && !values.piece) {
    const stopped = await signInBySteps(page, new URL(url).origin, signedIn.steps);
    if (stopped) throw new Error(scrub(stopped, tokens));
  }
  await page.goto(url, { waitUntil: 'load', timeout: 30_000 });
  await calm(page);
  await noteSecretsOn(page);
}

async function stop(): Promise<void> {
  await context?.close().catch(() => undefined);
  await browser?.close().catch(() => undefined);
  await pieces?.close().catch(() => undefined);
  for (const r of started.toReversed()) await bringDown(m, r).catch(() => undefined);
  forgetDriving(m.dir);
}

function onlyWhatTheGrammarAllows(given: Command): Command {
  const readAgainAsWords = parseDrive(driveArgv(given));
  if (!readAgainAsWords.ok) throw new Error(readAgainAsWords.says);
  return readAgainAsWords.command;
}

async function main(): Promise<void> {
  try {
    await open();
  } catch (error) {
    process.stderr.write(`${errorText(error)}\n`);
    await stop();
    process.exit(1);
  }
  const port = await freePort();
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c: Buffer) => (body += c.toString('utf8')));
    req.on('end', () => {
      void (async () => {
        const at = Date.now();
        if (req.headers['x-rehearse-drive'] !== secret) {
          res.writeHead(403).end();
          return;
        }
        let command: Command;
        try {
          command = onlyWhatTheGrammarAllows(JSON.parse(body) as Command);
        } catch (error) {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify(failed(null, at, 'usage', errorText(error))));
          return;
        }
        const seen = errors.length;
        const result: DriveResult =
          command.command === 'stop'
            ? { v: 1, ok: true, command: 'stop', ms: 0, file: null, tree: null, driver: 'browser' }
            : await act(page, command, at).catch((e: unknown) =>
                failed(command.command, at, 'crashed', errorText(e)),
              );
        const fresh = errors.slice(seen);
        const answer = scrubDeep(result.ok && fresh.length ? { ...result, errors: fresh } : result, tokens);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(answer), () => {
          if (command.command === 'stop') void stop().finally(() => process.exit(0));
        });
      })();
    });
  });
  server.listen(port, '127.0.0.1', () => {
    writeDriving(m.dir, {
      driver: 'browser',
      service: values.service ?? null,
      checkout,
      port,
      pid: process.pid,
      secret,
      since: new Date().toISOString(),
    });
    process.stdout.write(`ready ${port}\n`);
  });
  const end = () => void stop().finally(() => process.exit(0));
  process.once('SIGTERM', end);
  process.once('SIGINT', end);
}

void main();
