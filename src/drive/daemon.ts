import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';
import { errorText } from '../errors.ts';
import { loadManifest } from '../manifest/index.ts';
import { scrubDeep } from '../people/index.ts';
import { freePort } from '../services/index.ts';
import { act, failed, typedHow } from './browser.ts';
import { driveArgv, parseDrive, type Command, type DriveResult } from './grammar.ts';
import { openPage, type OpenedPage } from './open.ts';
import { forgetDriving, writeDriving } from './state.ts';
import { addToWalk, walked } from './walk.ts';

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
let opened: OpenedPage | null = null;

async function stop(): Promise<void> {
  await opened?.close().catch(() => undefined);
  forgetDriving(m.dir);
}

function onlyWhatTheGrammarAllows(given: Command): Command {
  const readAgainAsWords = parseDrive(driveArgv(given));
  if (!readAgainAsWords.ok) throw new Error(readAgainAsWords.says);
  return readAgainAsWords.command;
}

async function step(now: OpenedPage, command: Command, at: number): Promise<DriveResult> {
  if (command.command === 'stop')
    return { v: 1, ok: true, command: 'stop', ms: 0, file: null, tree: null, driver: 'browser' };
  const typed = await typedHow(now.page, command);
  const result = await act(now.page, command, at).catch((e: unknown) =>
    failed(command.command, at, 'crashed', errorText(e)),
  );
  const person = values.as ?? m.defaults.person;
  addToWalk(m.dir, scrubDeep(walked(command, result.ok, typed, now.tokens, person), now.tokens));
  return result;
}

async function main(): Promise<void> {
  let now: OpenedPage;
  try {
    now = await openPage(m, checkout, {
      service: values.service,
      piece: values.piece,
      world: values.world ?? m.defaults.world,
      as: values.as,
      start: values.start,
      scheme: values.scheme,
    });
    opened = now;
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
        const seen = now.errors.length;
        const result = await step(now, command, at);
        const fresh = now.errors.slice(seen);
        const answer = scrubDeep(
          result.ok && fresh.length ? { ...result, errors: fresh } : result,
          now.tokens,
        );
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
