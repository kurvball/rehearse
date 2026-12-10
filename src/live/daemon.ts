import { randomBytes } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import { parseArgs } from 'node:util';
import { errorText, RehearseError } from '../errors.ts';
import { withoutKeys, withoutKeysDeep } from '../keys/index.ts';
import { loadManifest } from '../manifest/index.ts';
import { downStartedHere, freePort } from '../services/index.ts';
import {
  eventsFileOf,
  forgetEvents,
  forgetTrying,
  keepEvent,
  logFileOf,
  SECRET_HEADER,
  writeTrying,
} from './background.ts';
import type { Side } from './events.ts';
import { openLiveTry, type LiveTry } from './try.ts';

const { values } = parseArgs({
  options: {
    manifest: { type: 'string' },
    cwd: { type: 'string' },
    scenario: { type: 'string' },
    service: { type: 'string' },
    base: { type: 'string' },
    on: { type: 'string' },
    world: { type: 'string' },
    as: { type: 'string' },
    devtools: { type: 'string' },
    scale: { type: 'string' },
  },
  strict: true,
});

const m = loadManifest(values.manifest!);
const secret = randomBytes(24).toString('hex');
let toldReady = false;
let live: LiveTry | null = null;
let stopAsked = false;

process.stdout.on('error', () => undefined);
const tell = (word: string, rest: string): void => {
  if (!toldReady) process.stdout.write(`${word} ${rest}\n`);
};
const progress = (line: string): void => {
  const shown = withoutKeys(line);
  appendFileSync(logFileOf(m), `${shown}\n`);
  tell('progress', shown);
};

const devtoolsOf = (given: string | undefined): Record<Side, number> | undefined => {
  if (!given) return undefined;
  const [base, head] = given.split(',').map(Number);
  return { base: base!, head: head! };
};

function stop(): void {
  stopAsked = true;
  if (live) void live.stop();
}

interface Answered {
  said: object;
  after?: () => void;
}

const STILL_OPENING = {
  ok: false,
  code: 'usage',
  says: 'The live try is still opening: ask again once `rehearse try start` has answered.',
};

async function answer(url: string | undefined, body: string): Promise<Answered> {
  if (url === '/alive') return { said: { ok: true } };
  if (url === '/stop') return { said: { ok: true }, after: stop };
  if (url !== '/point') return { said: { ok: false, code: 'usage', says: `The live try has no ${url}.` } };
  if (!live) return { said: STILL_OPENING };
  const side = (JSON.parse(body || '{}') as { side?: unknown }).side;
  if (side !== 'base' && side !== 'head')
    return { said: { ok: false, code: 'usage', says: 'Point at base or head.' } };
  await live.point(side);
  return { said: { ok: true } };
}

const refusal = (error: unknown) => ({
  ok: false,
  code: error instanceof RehearseError ? error.code : 'crashed',
  says: errorText(error),
});

const reply = (res: ServerResponse, body: object, after?: () => void): void =>
  void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body), after);

const server = createServer((req, res) => {
  let body = '';
  req.on('data', (c: Buffer) => (body += c.toString('utf8')));
  req.on('end', () => {
    if (req.method !== 'POST' || req.headers[SECRET_HEADER] !== secret) {
      res.writeHead(403).end();
      return;
    }
    void answer(req.url, body).then(
      ({ said, after }) => reply(res, said, after),
      (error: unknown) => reply(res, refusal(error)),
    );
  });
});

function quit(code: number): never {
  forgetTrying(m, process.pid);
  server.close();
  process.exit(code);
}

async function main(): Promise<void> {
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  const port = await freePort();
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  writeTrying(m, { pid: process.pid, port, secret, since: new Date().toISOString() });
  try {
    live = (
      await openLiveTry(
        {
          manifest: m,
          scenario: values.scenario ?? null,
          service: values.service ?? null,
          base: values.base ?? null,
          checkout: values.on ?? null,
          world: values.world ?? null,
          as: values.as ?? null,
          cwd: values.cwd,
          progress,
        },
        {
          devtools: devtoolsOf(values.devtools),
          ...(values.scale === undefined ? {} : { scale: Number(values.scale) }),
        },
      )
    ).live;
  } catch (error) {
    await downStartedHere().catch(() => undefined);
    tell('failed', JSON.stringify(refusal(error)));
    forgetEvents(m);
    quit(1);
  }
  if (stopAsked) void live.stop();
  const file = eventsFileOf(m);
  for await (const event of live.events) {
    keepEvent(file, withoutKeysDeep(event));
    if (event.type === 'ready') {
      tell('ready', String(port));
      toldReady = true;
    }
  }
  quit(0);
}

void main();
