import { randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import path from 'node:path';
import { readAnnouncement } from '../compare/index.ts';
import { RehearseError, errorText } from '../errors.ts';
import { checkoutFor } from '../git/index.ts';
import { copiesFor, type Copies } from '../repositories/index.ts';
import {
  parseHurl,
  Refusal,
  sendFile,
  startPieceServer,
  type Fetcher,
  type PieceSpec,
  type PieceServer,
} from '../kinds/index.ts';
import type { Manifest } from '../manifest/index.ts';
import { scrubDeep } from '../people/index.ts';
import type { Observation } from '../run/index.ts';
import { readScenarios, type Scenario } from '../scenarios/index.ts';
import { alive, stateDir } from '../services/index.ts';
import { apiOf } from './api.ts';
import { baseAsked, lastCompared } from './compared.ts';
import { serveFile, servePage } from './files.ts';
import { refusalOf, STAGE_HOST } from './guard.ts';
import {
  answer,
  bodyOf,
  fail,
  json,
  personIn,
  sideOf,
  str,
  worldIn,
  type Handler,
  type Side,
} from './http.ts';
import { servicesForSending } from './sending.ts';

export { STAGE_HOST };
export type { Side };

export interface StageOptions {
  manifest: Manifest;
  repo: string;
  cwd: string;
  head: string | null;
  base: string | null;
  port: number;
  anyPort?: boolean;
  announce?: string | null;
  announceFrom?: 'changesets' | null;
  said?: readonly string[];
  progress: (line: string) => void;
  baseRepositories?: Readonly<Record<string, string>>;
  headRepositories?: Readonly<Record<string, string>>;
}

export interface Stage {
  url: string;
  port: number;
  server: Server;
  stopAsked: Promise<void>;
  close(): Promise<void>;
  forget(): void;
}

export interface RunningStage {
  url: string;
  port: number;
  pid: number;
  since: string | null;
  base: string | null;
  head: string | null;
  secret: string | null;
}

export const STOP_HEADER = 'x-rehearse-stage';

const SHARE_ONE_SET_OF_SERVICES = ['POST /api/run', 'POST /api/compare', 'POST /api/send'];

export const stageFile = (m: Manifest): string => path.join(stateDir(m.dir), 'stage.json');

const ONLY_THIS_USER_READS = 0o600;

async function answeredBy(url: string, pid: number): Promise<boolean> {
  try {
    const who = await fetch(new URL('/api/who', url), { signal: AbortSignal.timeout(3000) });
    if (who.status === 200) return ((await who.json()) as { pid?: number }).pid === pid;
    await who.body?.cancel();
    if (who.status !== 404) return false;
    const index = await fetch(new URL('/api/index', url), { signal: AbortSignal.timeout(3000) });
    await index.body?.cancel();
    return index.status === 200;
  } catch {
    return false;
  }
}

const sameSecret = (given: string | string[] | undefined, secret: string): boolean =>
  typeof given === 'string' &&
  given.length === secret.length &&
  timingSafeEqual(Buffer.from(given), Buffer.from(secret));

const withheldFrom = (m: Manifest): string[] => [stageFile(m), path.join(stateDir(m.dir), 'try')];

export function recordedStage(m: Manifest): RunningStage | null {
  let s: Partial<RunningStage>;
  try {
    s = JSON.parse(readFileSync(stageFile(m), 'utf8')) as Partial<RunningStage>;
  } catch {
    return null;
  }
  if (!s.url || !s.pid) return null;
  return {
    url: s.url,
    port: s.port ?? Number(new URL(s.url).port),
    pid: s.pid,
    since: s.since ?? null,
    base: s.base ?? null,
    head: s.head ?? null,
    secret: s.secret ?? null,
  };
}

export async function runningStage(m: Manifest): Promise<RunningStage | null> {
  const s = recordedStage(m);
  if (!s || !alive(s.pid)) return null;
  return (await answeredBy(s.url, s.pid)) ? s : null;
}

export function boundTo(
  origins: readonly string[],
  refused: (origin: string) => void,
  fetcher: Fetcher = fetch,
): Fetcher {
  return (input, init) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const origin = new URL(href).origin;
    if (!origins.includes(origin)) {
      refused(origin);
      return Promise.reject(new Error(`not sent to ${origin}`));
    }
    return fetcher(input, init);
  };
}

const listenAt = (server: Server, at: number) =>
  new Promise<void>((resolve, reject) => {
    const failed = (error: NodeJS.ErrnoException) => reject(error);
    server.once('error', failed);
    server.listen(at, STAGE_HOST, () => {
      server.off('error', failed);
      resolve();
    });
  });

export async function startStage(o: StageOptions): Promise<Stage> {
  const m = o.manifest;
  const other = await runningStage(m);
  if (other && other.pid !== process.pid)
    throw new RehearseError(
      'stage',
      `A stage already runs for this repository at ${other.url} (pid ${other.pid}). Open it, or stop it with rehearse stage stop.`,
    );
  if (o.announce) readAnnouncement(o.announce);
  const head = o.head
    ? await checkoutFor(m, o.repo, o.head, o.progress, [], o.cwd)
    : { path: o.repo, ref: null };
  let base: { path: string; ref: string | null } | null = null;
  const baseRef = o.base ?? m.base;
  const baseCheckout = async () =>
    (base ??= await checkoutFor(m, head.path, baseRef, o.progress, [head.path], o.cwd));
  const checkoutOf = async (side: Side) => (side === 'head' ? head.path : (await baseCheckout()).path);
  const copies = new Map<Side, Promise<Copies>>();
  const copiesOn = (side: Side): Promise<Copies> => {
    const known = copies.get(side);
    if (known) return known;
    const given = (side === 'head' ? o.headRepositories : o.baseRepositories) ?? {};
    const resolving = checkoutOf(side).then((dir) => copiesFor(m, given, dir, o.progress, o.cwd));
    resolving.catch(() => copies.delete(side));
    copies.set(side, resolving);
    return resolving;
  };
  const scenarioOn = async (side: Side, id: string): Promise<Scenario | null> =>
    (await readScenarios(m, await checkoutOf(side))).scenarios.find((s) => s.id === id) ?? null;
  const sending = servicesForSending(m, checkoutOf, copiesOn, o.progress);
  const pieces = new Map<string, PieceServer>();

  const api: Record<string, Handler> = {
    ...apiOf({
      m,
      asked: { ...o, announce: o.announce ?? null, announceFrom: o.announceFrom ?? null, said: o.said ?? [] },
      head,
      baseRef,
      checkoutOf,
      copiesOn,
      scenarioOn,
      runs: new Map<string, Observation>(),
      compared: lastCompared(
        path.join(stateDir(m.dir), 'compare'),
        head.path,
        baseAsked(head.path, baseRef, o.cwd),
      ),
      sending,
      triesFile: path.join(stateDir(m.dir), 'tries.jsonl'),
    }),
    'POST /api/send': async (req) => {
      const b = await bodyOf(req);
      const side = sideOf(b.side);
      const text = str(b.text);
      if (!text) throw new RehearseError('usage', 'Give the call’s text to send.');
      const as = personIn(m, b.person);
      const own = str(b.id) ? await scenarioOn(side, str(b.id)!) : null;
      const world = worldIn(m, b.world) ?? own?.world ?? m.defaults.world;
      let parsed;
      try {
        parsed = parseHurl(text, 'stage.hurl').calls[0];
      } catch (error) {
        if (error instanceof Refusal) throw new RehearseError('usage', `Line ${error.line}: ${error.says}`);
        throw error;
      }
      if (!parsed)
        throw new RehearseError(
          'usage',
          'The text holds no call: start it with a method and a URL, such as GET {{api}}/health.',
        );
      const s = await sending.upOnlyOn(side, world);
      const service = m.scenarios.calls.service ?? m.defaults.service;
      const running = s.running.find((r) => r.name === service);
      const origins = s.running.flatMap((r) => {
        try {
          return r.url ? [new URL(r.url).origin] : [];
        } catch {
          return [];
        }
      });
      let elsewhere: string | null = null;
      const { sent } = await sendFile(
        [parsed],
        {
          variables: {
            ...s.variables,
            ...m.scenarios.calls.variables,
            ...(running?.url && { api: running.url.replace(/\/+$/, '') }),
          },
          people: s.tokens,
          as,
        },
        null,
        boundTo(origins, (origin) => (elsewhere = origin)),
      );
      if (elsewhere)
        throw new RehearseError(
          'usage',
          `The stage sends calls only to this product's services (${origins.join(', ') || 'none is up'}), not to ${elsewhere}.`,
        );
      const one = sent[0]!;
      return scrubDeep(
        {
          v: 1,
          side,
          request: one.request,
          who: one.who,
          status: one.status,
          contentType: one.contentType,
          body: one.body,
          failures: one.failures,
          ms: one.ms,
        },
        s.tokens,
      );
    },
    'GET /api/piece': async (_req, url) => {
      const id = url.searchParams.get('id') ?? '';
      const side = sideOf(url.searchParams.get('side'));
      const s = await scenarioOn(side, id);
      const spec = s?.spec as PieceSpec | undefined;
      if (!s || s.kind !== 'piece' || !spec?.packageDir)
        throw new RehearseError(
          'no_scenario',
          `The ${side} has no piece “${id}” with a package that runs Vite and React.`,
        );
      const key = `${side}|${spec.packageDir}`;
      let server = pieces.get(key);
      if (!server) {
        server = await startPieceServer({
          dir: spec.packageDir,
          state: stateDir(m.dir),
          config: m.scenarios.pieces.config ?? null,
          styles: m.scenarios.pieces.styles ?? null,
          preview: m.scenarios.pieces.preview ?? null,
          pieces: [{ file: spec.inPackage, exportName: spec.exportName }],
          progress: o.progress,
        });
        pieces.set(key, server);
      }
      return { v: 1, url: server.canvas(spec.inPackage, spec.exportName) };
    },
  };

  let queue: Promise<unknown> = Promise.resolve();
  const oneAtATime = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.catch(() => undefined);
    return next;
  };
  for (const key of SHARE_ONE_SET_OF_SERVICES) {
    const work = api[key]!;
    api[key] = (req, url) => oneAtATime(() => work(req, url));
  }

  const secret = randomBytes(24).toString('hex');
  let askedToStop = (): void => undefined;
  const stopAsked = new Promise<void>((resolve) => (askedToStop = resolve));
  let port = 0;
  const handle = (req: IncomingMessage, res: ServerResponse): void => {
    const refused = refusalOf(req, port);
    if (refused) return fail(res, refused[0], 'refused', refused[1]);
    let url: URL;
    try {
      url = new URL(req.url ?? '/', `http://${STAGE_HOST}:${port}`);
    } catch {
      return fail(res, 400, 'usage', 'That address makes no sense to the stage.');
    }
    if (req.method === 'POST' && url.pathname === '/api/stop') {
      req.resume();
      if (!sameSecret(req.headers[STOP_HEADER], secret))
        return fail(res, 403, 'refused', 'Only rehearse stage stop stops the stage.');
      res.once('finish', askedToStop);
      return json(res, 202, { v: 1, ok: true });
    }
    if (req.method === 'GET' && url.pathname === '/api/who')
      return json(res, 200, { v: 1, pid: process.pid });
    const handler = api[`${req.method} ${url.pathname}`];
    if (handler) return answer(res, handler(req, url));
    if (url.pathname === '/files')
      return serveFile(
        res,
        url.searchParams.get('path') ?? '',
        [stateDir(m.dir), head.path, ...(base ? [base.path] : [])],
        withheldFrom(m),
      );
    servePage(res, url.pathname);
  };

  const server = createServer((req, res) => {
    res.setHeader('x-content-type-options', 'nosniff');
    try {
      handle(req, res);
    } catch (error) {
      if (!res.headersSent) fail(res, 500, 'crashed', errorText(error));
      else res.destroy();
    }
  });
  try {
    await listenAt(server, o.port);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
    if (!o.anyPort)
      throw new RehearseError('stage', `Port ${o.port} is taken: give the stage another with --port.`);
    await listenAt(server, 0);
  }
  port = (server.address() as { port: number }).port;
  const url = `http://${STAGE_HOST}:${port}/`;
  mkdirSync(stateDir(m.dir), { recursive: true });
  const writing = `${stageFile(m)}.${process.pid}`;
  writeFileSync(
    writing,
    `${JSON.stringify(
      { url, port, pid: process.pid, since: new Date().toISOString(), base: baseRef, head: o.head, secret },
      null,
      2,
    )}\n`,
    { mode: ONLY_THIS_USER_READS },
  );
  renameSync(writing, stageFile(m));
  function forget(): void {
    try {
      const written = JSON.parse(readFileSync(stageFile(m), 'utf8')) as { pid: number };
      if (written.pid === process.pid) writeFileSync(stageFile(m), '{}\n');
    } catch {
      return;
    }
  }
  return {
    url,
    port,
    server,
    stopAsked,
    forget,
    async close() {
      forget();
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      for (const p of pieces.values()) await p.close().catch(() => undefined);
      await sending.takeDown().catch(() => undefined);
    },
  };
}
