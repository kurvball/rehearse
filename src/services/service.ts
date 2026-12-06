import { spawn } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { connect, createServer } from 'node:net';
import path from 'node:path';
import { RehearseError } from '../errors.ts';
import { sh, tail } from '../exec.ts';
import { keysFor, knowKeys, maskKeysIn, withoutKeys } from '../keys/index.ts';
import { fill, fillEnv, type Manifest, type Service, type Standin } from '../manifest/index.ts';
import {
  alive,
  checkoutKey,
  forget,
  remember,
  rememberIfStillUp,
  runningServices,
  stateDir,
  type Running,
} from './registry.ts';

const POLL_MS = 250;
const HANDOVER_MS = 1_000;
const STOP_MS = 5_000;
const TRIES_FOR_A_PORT_NOT_YET_HANDED_OUT = 20;

const anyFreePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });

const LONG_ENOUGH_FOR_ITS_SERVICE_TO_LISTEN_MS = 120_000;
const handedOutAt = new Map<number, number>();

export async function freePort(): Promise<number> {
  const now = Date.now();
  for (const [port, at] of handedOutAt)
    if (now - at > LONG_ENOUGH_FOR_ITS_SERVICE_TO_LISTEN_MS) handedOutAt.delete(port);
  let port = await anyFreePort();
  for (let i = 0; i < TRIES_FOR_A_PORT_NOT_YET_HANDED_OUT && handedOutAt.has(port); i += 1)
    port = await anyFreePort();
  handedOutAt.set(port, now);
  return port;
}

const checkoutsInUseHere = new Map<string, number>();

export async function inUse<T>(checkout: string, work: () => Promise<T>): Promise<T> {
  const key = path.resolve(checkout);
  checkoutsInUseHere.set(key, (checkoutsInUseHere.get(key) ?? 0) + 1);
  try {
    return await work();
  } finally {
    const left = (checkoutsInUseHere.get(key) ?? 1) - 1;
    if (left > 0) checkoutsInUseHere.set(key, left);
    else checkoutsInUseHere.delete(key);
  }
}

const portTaken = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = connect({ port, host: '127.0.0.1' });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });

export function standinsFor(
  m: Manifest,
  service: string,
  real: ReadonlySet<string>,
): { standin: Standin; real: boolean }[] {
  for (const name of real)
    if (!m.standins[name])
      throw new RehearseError('usage', `There is no stand-in “${name}” to replace with the real one.`, {
        exit: 2,
      });
  return Object.values(m.standins)
    .filter((s) => s.services === null || s.services.includes(service))
    .map((standin) => {
      const isReal = real.has(standin.name);
      if (isReal && standin.real === null)
        throw new RehearseError(
          'no_real',
          `The stand-in ${standin.name} has no real one to choose locally: its manifest entry names no \`real\`.`,
        );
      return { standin, real: isReal };
    });
}

export interface UpOptions {
  world: string | null;
  real: ReadonlySet<string>;
  vars: Record<string, string>;
  roots?: Readonly<Record<string, string>>;
  progress?: (line: string) => void;
}

export const rootOf = (r: Running): string => r.root ?? r.checkout;

export const cwdOf = (s: Service | undefined, r: Running): string =>
  s?.cwd ? path.resolve(rootOf(r), s.cwd) : rootOf(r);

export function upFromAnotherCopy(
  m: Manifest,
  r: Running,
  roots: Readonly<Record<string, string>>,
): string | null {
  const repository = m.services[r.name]?.repository;
  const wanted = repository ? roots[repository] : undefined;
  if (!wanted || path.resolve(rootOf(r)) === path.resolve(wanted)) return null;
  return `${r.name} is already up from ${rootOf(r)}, and this needs it from ${wanted}: stop it with \`rehearse down ${r.name}\`.`;
}

const logDir = (m: Manifest) => path.join(stateDir(m.dir), 'logs');

export const logOf = (m: Manifest, name: string, checkout: string): string =>
  path.join(logDir(m), `${name}@${checkoutKey(checkout)}.log`);

function signalledIfStillThere(pid: number, signal: NodeJS.Signals): boolean {
  try {
    process.kill(pid, signal);
    return true;
  } catch {
    return false;
  }
}

function killGroup(pid: number, signal: NodeJS.Signals): void {
  if (!signalledIfStillThere(-pid, signal)) signalledIfStillThere(pid, signal);
}

async function readyNow(
  ready: Service['ready'],
  vars: Record<string, string>,
  env: Record<string, string>,
  cwd: string,
  log: string,
  port: number | null,
): Promise<boolean> {
  if (ready === null) return port === null ? true : portTaken(port);
  if ('http' in ready) {
    try {
      const r = await fetch(fill(ready.http, vars), {
        signal: AbortSignal.timeout(2_000),
        redirect: 'manual',
      });
      await r.body?.cancel();
      return r.status < 500;
    } catch {
      return false;
    }
  }
  if ('command' in ready)
    return (await sh(fill(ready.command, vars), { cwd, env, timeoutMs: 15_000 })).code === 0;
  try {
    return new RegExp(ready.log).test(readFileSync(log, 'utf8'));
  } catch {
    return false;
  }
}

export async function liveServices(m: Manifest, checkout: string | null = null): Promise<Running[]> {
  const out: Running[] = [];
  for (const r of runningServices(m.dir)) {
    if (checkout !== null && path.resolve(r.checkout) !== path.resolve(checkout)) continue;
    if (alive(r.pid)) {
      out.push(r);
      continue;
    }
    const s = m.services[r.name];
    const answers = s?.ready
      ? await readyNow(s.ready, varsOf(m, r), envOf(m, r), cwdOf(s, r), '', r.port)
      : r.port !== null
        ? await portTaken(r.port)
        : false;
    if (answers) out.push(r);
    else forget(m.dir, r.name, r.checkout);
  }
  return out;
}

export const restartable = (r: Running): boolean => !!(r.up && r.down && r.daemon);

const upsStillExiting = new WeakMap<Running, { exiting: Promise<void>; until: number }>();

export async function handoverSettled(r: Running): Promise<void> {
  const still = upsStillExiting.get(r);
  if (!still) return;
  const left = still.until - Date.now();
  if (left > 0) {
    let timer: NodeJS.Timeout | undefined;
    const windowCloses = new Promise((resolve) => (timer = setTimeout(resolve, left)));
    await Promise.race([still.exiting, windowCloses]);
    clearTimeout(timer);
  }
  upsStillExiting.delete(r);
}

function varsOf(m: Manifest, r: Running): Record<string, string> {
  return (
    r.vars ?? {
      checkout: rootOf(r),
      manifest: m.dir,
      ...(r.scratch && { scratch: r.scratch }),
      ...(r.world && { world: r.world }),
      ...(r.port !== null && { port: String(r.port) }),
      ...(r.url && { url: r.url }),
    }
  );
}

function serviceEnv(
  s: Service,
  standins: readonly { standin: Standin; real: boolean }[],
  vars: Record<string, string>,
  scratch: string | null,
  port: number | null,
): Record<string, string> {
  return {
    ...fillEnv(s.env, vars),
    ...Object.assign(
      {},
      ...standins.map(({ standin, real }) => fillEnv(real ? standin.real!.env : standin.env, vars)),
    ),
    ...(s.isolate && scratch && { [s.isolate.env]: scratch }),
    ...(port !== null && { PORT: String(port) }),
    ...(scratch && { REHEARSE_SCRATCH: scratch }),
  };
}

const REAL = ':real';

export function envOf(m: Manifest, r: Running): Record<string, string> {
  if (r.env) return r.env;
  const s = m.services[r.name];
  if (!s)
    return {
      ...(r.port !== null && { PORT: String(r.port) }),
      ...(r.scratch && { REHEARSE_SCRATCH: r.scratch }),
    };
  const standins = r.standins.flatMap((named) => {
    const real = named.endsWith(REAL);
    const standin = m.standins[real ? named.slice(0, -REAL.length) : named];
    return standin && (!real || standin.real) ? [{ standin, real }] : [];
  });
  return serviceEnv(s, standins, varsOf(m, r), r.scratch, r.port);
}

export async function restart(
  m: Manifest,
  r: Running,
  whileDown: () => Promise<void> = async () => undefined,
): Promise<string | null> {
  const s = m.services[r.name];
  if (!s || !restartable(r)) return null;
  const cwd = cwdOf(s, r);
  const env = envOf(m, r);
  let keys: Record<string, string>;
  try {
    keys = await keysFor(m, s);
  } catch (error) {
    return (error as Error).message;
  }
  await sh(r.down!, { cwd, env, timeoutMs: 60_000 });
  await whileDown();
  const up = await sh(r.up!, { cwd, env: { ...env, ...keys }, timeoutMs: s.timeoutMs });
  const upSaidThisTime = logOf(m, s.name, r.checkout);
  writeFileSync(upSaidThisTime, withoutKeys(`${up.stdout}${up.stderr}`));
  if (up.code !== 0)
    return `${s.name} didn't come up again (exit ${up.code}): ${tail(withoutKeys(up.stderr || up.stdout))}`;
  const vars = varsOf(m, r);
  const begun = Date.now();
  while (!(await readyNow(s.ready, vars, env, cwd, upSaidThisTime, r.port))) {
    if (Date.now() - begun > s.timeoutMs)
      return `${s.name} wasn't ready again after ${Math.round(s.timeoutMs / 1000)} seconds.`;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  return null;
}

const startedHereNotHandedOver = new Map<string, { m: Manifest; r: Running }>();
const keyOf = (r: Running) => `${r.name}@${path.resolve(r.checkout)}`;

export const release = (r: Running): boolean => startedHereNotHandedOver.delete(keyOf(r));

let stoppingWhatStartedHere = false;

export async function downStartedHere(): Promise<void> {
  stoppingWhatStartedHere = true;
  while (startedHereNotHandedOver.size > 0)
    for (const [key, { m, r }] of [...startedHereNotHandedOver].toReversed()) {
      startedHereNotHandedOver.delete(key);
      await bringDown(m, r).catch(() => undefined);
    }
}

export async function bringUp(
  m: Manifest,
  s: Service,
  checkout: string,
  options: UpOptions,
): Promise<Running> {
  const root = s.repository === null ? checkout : options.roots?.[s.repository];
  if (root === undefined)
    throw new RehearseError(
      'service',
      `${s.name} runs in the repository ${s.repository}, and Rehearse has no copy of it for ${checkout}.`,
    );
  const upThere = () =>
    runningServices(m.dir).find(
      (r) => r.name === s.name && path.resolve(r.checkout) === path.resolve(checkout),
    );
  const already = upThere();
  if (already) {
    const another = upFromAnotherCopy(m, already, options.roots ?? {});
    if (another) throw new RehearseError('service', another);
    await knowKeys(m, s);
    if (alive(already.pid) || !s.ready) return already;
    if (
      await readyNow(
        s.ready,
        {
          ...(already.url && { url: already.url }),
          ...(already.port !== null && { port: String(already.port) }),
        },
        envOf(m, already),
        cwdOf(s, already),
        '',
        already.port,
      )
    )
      return already;
    forget(m.dir, already.name, already.checkout);
  }
  const keys = await keysFor(m, s);
  const startedMeanwhile = upThere();
  if (startedMeanwhile && alive(startedMeanwhile.pid)) return startedMeanwhile;
  let port: number | null = null;
  if (s.port === 'auto') port = await freePort();
  else if (typeof s.port === 'number') {
    port = s.port;
    if (await portTaken(port))
      throw new RehearseError(
        'service',
        `${s.name} listens on port ${port}, and something already answers there. Stop it, or give the service port: auto.`,
      );
  }
  const standins = standinsFor(m, s.name, options.real);
  const cwd = s.cwd ? path.resolve(root, s.cwd) : root;
  if (!existsSync(cwd)) throw new RehearseError('service', `${s.name} runs in ${cwd}, which isn't there.`);
  mkdirSync(path.join(stateDir(m.dir), 'scratch'), { recursive: true });
  const scratch = mkdtempSync(path.join(stateDir(m.dir), 'scratch', `${s.name}-${checkoutKey(checkout)}-`));
  const vars: Record<string, string> = {
    ...options.vars,
    checkout: root,
    manifest: m.dir,
    scratch,
    ...(options.world !== null && { world: options.world }),
    ...(port !== null && { port: String(port) }),
  };
  const url = s.url === null ? null : fill(s.url, vars);
  if (url !== null) vars.url = url;
  const env = serviceEnv(s, standins, vars, scratch, port);
  if (stoppingWhatStartedHere) {
    rmSync(scratch, { recursive: true, force: true });
    throw new RehearseError('service', `Rehearse is stopping, so it doesn't bring ${s.name} up.`);
  }
  mkdirSync(logDir(m), { recursive: true });
  const log = logOf(m, s.name, checkout);
  const out = openSync(log, 'w');
  const command = fill(s.up, vars);
  options.progress?.(`Bringing ${s.name} up in ${root}: ${command}`);
  const child = spawn('/bin/sh', ['-c', command], {
    cwd,
    env: { ...process.env, ...env, ...keys },
    stdio: ['ignore', out, out],
    detached: true,
  });
  closeSync(out);
  let exited: number | null | undefined;
  const exit = new Promise<number | null>((resolve) => {
    child.on('exit', (code) => resolve((exited = code)));
    child.on('error', () => resolve((exited = 127)));
  });
  child.unref();
  const pid = child.pid;
  if (pid === undefined) {
    rmSync(scratch, { recursive: true, force: true });
    throw new RehearseError('service', `${s.name} didn't start: \`${command}\`.`);
  }
  const running: Running = {
    name: s.name,
    checkout,
    ...(s.repository !== null && { root }),
    pid,
    port,
    url,
    since: new Date().toISOString(),
    down: s.down === null ? null : fill(s.down, vars),
    scratch,
    standins: standins.map(({ standin, real }) => (real ? `${standin.name}:real` : standin.name)),
    up: command,
    env,
    vars,
    world: options.world,
    starting: true,
  };
  remember(m.dir, running);
  startedHereNotHandedOver.set(keyOf(running), { m, r: running });
  const begun = Date.now();
  const said = () => tail(withoutKeys(readFileSync(log, 'utf8')), 4);
  const giveUp = async (why: string): Promise<never> => {
    maskKeysIn(log);
    await bringDown(m, running);
    throw new RehearseError('service', why);
  };
  for (;;) {
    if (exited !== undefined && exited !== 0)
      return giveUp(
        `${s.name} stopped before it was ready (exit ${exited}): ${said() || 'it said nothing'}. Its log: ${log}`,
      );
    if (await readyNow(s.ready, vars, env, cwd, log, port)) break;
    if (Date.now() - begun > s.timeoutMs)
      return giveUp(
        `${s.name} wasn't ready after ${Math.round(s.timeoutMs / 1000)} seconds. ${said() ? `It last said: ${said()}. ` : ''}Its log: ${log}`,
      );
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  maskKeysIn(log);
  running.starting = false;
  running.daemon = exited === 0;
  remember(m.dir, running);
  const until = Date.now() + HANDOVER_MS;
  if (exited === undefined)
    upsStillExiting.set(running, {
      until,
      exiting: exit.then((code) => {
        if (code !== 0 || Date.now() > until) return;
        running.daemon = true;
        rememberIfStillUp(m.dir, running);
      }),
    });
  options.progress?.(`${s.name} is ready${url ? ` at ${url}` : ''} (${Date.now() - begun} ms).`);
  return running;
}

export async function bringDown(m: Manifest, r: Running, progress?: (line: string) => void): Promise<void> {
  if (r.down) {
    const s = m.services[r.name];
    const cwd = cwdOf(s, r);
    await sh(r.down, {
      cwd,
      timeoutMs: 30_000,
      env: envOf(m, r),
    });
  }
  killGroup(r.pid, 'SIGTERM');
  const begun = Date.now();
  while (alive(r.pid) && Date.now() - begun < STOP_MS)
    await new Promise((resolve) => setTimeout(resolve, 100));
  if (alive(r.pid)) killGroup(r.pid, 'SIGKILL');
  if (r.scratch) rmSync(r.scratch, { recursive: true, force: true });
  forget(m.dir, r.name, r.checkout);
  startedHereNotHandedOver.delete(keyOf(r));
  progress?.(`${r.name} is down (${r.checkout}).`);
}

export async function makeRoom(
  m: Manifest,
  checkout: string,
  progress?: (line: string) => void,
): Promise<void> {
  const others = runningServices(m.dir).filter((r) => path.resolve(r.checkout) !== path.resolve(checkout));
  const sets = [...new Set(others.map((r) => path.resolve(r.checkout)))];
  const over = sets.length + 1 - m.budget.services;
  if (over <= 0) return;
  const notInUseHere = sets.filter((set) => !checkoutsInUseHere.has(set));
  for (const set of notInUseHere.slice(0, over)) {
    progress?.(
      `The budget allows ${m.budget.services} set${m.budget.services === 1 ? '' : 's'} of services at once: stopping those in ${set}.`,
    );
    for (const r of others.filter((x) => path.resolve(x.checkout) === set)) await bringDown(m, r, progress);
  }
}
