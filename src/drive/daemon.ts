import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';
import { errorText } from '../errors.ts';
import { withoutKeysDeep } from '../keys/index.ts';
import { loadManifest } from '../manifest/index.ts';
import { scrubDeep } from '../people/index.ts';
import { freePort } from '../services/index.ts';
import { act, failed, fieldNow, focusedNow, recheckNow } from './browser.ts';
import { driveArgv, parseDrive, type Command, type DriveResult } from './grammar.ts';
import { StepLog } from './log.ts';
import { openPage, type OpenedPage } from './open.ts';
import { SECRETS, type BecameSecret, type SecretsInPage } from './watcher.ts';
import { FLUSH, forgetDriving, writeDriving } from './state.ts';
import { beginWalk, startWithoutTokens } from './walk.ts';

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
const secret = randomBytes(24).toString('hex');
const person = values.as ?? m.defaults.person;
const SAID_SECRET = '__rehearseSaidSecret';
let opened: OpenedPage | null = null;
let log: StepLog | null = null;
const toldBeforeTheLog: BecameSecret[] = [];

interface Telling {
  binding: string;
  secrets: string;
}

function tellWhenSecret({ binding, secrets }: Telling): void {
  const api = (window as unknown as Record<symbol, SecretsInPage | undefined>)[Symbol.for(secrets)];
  api?.onSecret((became) => {
    const call = (window as unknown as Record<string, ((b: BecameSecret) => Promise<void>) | undefined>)[
      binding
    ];
    void call?.(became);
  });
}

const isBecameSecret = (v: unknown): v is BecameSecret =>
  Boolean(v) &&
  typeof (v as BecameSecret).key === 'string' &&
  Array.isArray((v as BecameSecret).identities) &&
  (v as BecameSecret).identities.every((i) => typeof i === 'string');

function heard(became: unknown): void {
  if (!isBecameSecret(became)) return;
  if (log) log.became([became]);
  else toldBeforeTheLog.push(became);
}

async function lookAgain(now: OpenedPage, steps: StepLog): Promise<void> {
  steps.settle(await recheckNow(now.page, steps.keys()));
}

async function stop(): Promise<void> {
  if (opened && log) await lookAgain(opened, log).catch(() => undefined);
  await opened?.close().catch(() => undefined);
  forgetDriving(m.dir);
}

function onlyWhatTheGrammarAllows(given: Command): Command {
  const readAgainAsWords = parseDrive(driveArgv(given));
  if (!readAgainAsWords.ok) throw new Error(readAgainAsWords.says);
  return readAgainAsWords.command;
}

async function step(now: OpenedPage, steps: StepLog, command: Command, at: number): Promise<DriveResult> {
  await lookAgain(now, steps);
  if (command.command === 'stop')
    return { v: 1, ok: true, command: 'stop', ms: 0, file: null, tree: null, driver: 'browser' };
  const before =
    command.command === 'fill'
      ? await fieldNow(now.page, command.name, command.role)
      : command.command === 'type'
        ? await focusedNow(now.page)
        : null;
  const result = await act(now.page, command, at).catch((e: unknown) =>
    failed(command.command, at, 'crashed', errorText(e)),
  );
  const after = before ? await focusedNow(now.page) : null;
  steps.took(command, result.ok, before && after ? steps.typedOf(command, before, after) : 'shown', before);
  return result;
}

async function main(): Promise<void> {
  let now: OpenedPage;
  let steps: StepLog;
  try {
    now = await openPage(
      m,
      checkout,
      {
        service: values.service,
        piece: values.piece,
        world: values.world ?? m.defaults.world,
        as: values.as,
        start: values.start,
        scheme: values.scheme,
      },
      {
        prepare: async (context) => {
          await context.exposeBinding(SAID_SECRET, (_source, became: unknown) => heard(became));
          await context.addInitScript(tellWhenSecret, { binding: SAID_SECRET, secrets: SECRETS });
        },
      },
    );
    opened = now;
    steps = new StepLog(m.dir, now.tokens, person);
    log = steps;
    steps.became(toldBeforeTheLog.splice(0));
    const start = values.start ? startWithoutTokens(values.start, now.tokens) : null;
    beginWalk(m.dir, {
      driver: 'browser',
      service: values.piece ? null : now.service,
      piece: values.piece ?? null,
      world: values.world ?? m.defaults.world,
      person,
      start: start?.start ?? null,
      since: new Date().toISOString(),
      ...(start?.trimmed && { trimmed: true as const }),
    });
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
        if (req.url === FLUSH) {
          await lookAgain(now, steps);
          res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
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
        const seen = now.errors.length;
        const result = await step(now, steps, command, at);
        const fresh = now.errors.slice(seen);
        const answer = scrubDeep(
          result.ok && fresh.length ? { ...result, errors: fresh } : result,
          now.tokens,
        );
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(withoutKeysDeep(answer)), () => {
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
