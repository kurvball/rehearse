import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Command } from './command.ts';
import { checkoutOf, manifestOf, said } from './command.ts';
import {
  addToWalk,
  beginWalk,
  failed,
  driveArgv,
  exitOf,
  parseDrive,
  resultText,
  VERBS,
  forgetDriving,
  readDriving,
  walked,
  writeDriving,
  type DriveResult,
  type Verb,
} from '../drive/index.ts';
import { sh, tail } from '../exec.ts';
import { fillEnv } from '../manifest/index.ts';
import { applyWorld, baseVars } from '../run/index.ts';
import { alive, runningServices, stateDir, bringDown, bringUp, release } from '../services/index.ts';

const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
const here = fileURLToPath(import.meta.url);
const daemonFile = path.join(path.dirname(here), '..', 'drive', `daemon${path.extname(here)}`);

const answer = (r: DriveResult) => said(r, resultText(r), exitOf(r));

function endIfStillThere(pid: number): boolean {
  try {
    process.kill(pid, 'SIGTERM');
    return true;
  } catch {
    return false;
  }
}

async function untilTheDaemonHasClosedWhatItBroughtUp(pid: number | undefined): Promise<void> {
  if (!pid) return;
  const begun = Date.now();
  while (alive(pid) && Date.now() - begun < 30_000) await new Promise((resolve) => setTimeout(resolve, 100));
}

export const drive: Command = {
  name: 'drive',
  summary:
    'Drives the product one step at a time for an agent: click, type, key, fill, snapshot, screenshot, stop.',
  usage: `rehearse drive <step> [--json]

  rehearse drive start [--service <name> | --piece <id>] [--world <name>] [--as <person>] [--on <checkout>] [--start <path>] [--scheme light|dark]
      Brings the service up and opens it, signed in as the person; it stays up until stop.
      A service with its own driver (drive: in rehearse.yaml) is driven through it.
  rehearse drive click --name <name> [--role <role>]
  rehearse drive fill --name <name> [--role <role>] --with <text>
  rehearse drive type <text>
  rehearse drive key <key>             Enter, Escape, Meta+k, ControlOrMeta+j…
  rehearse drive snapshot [--name <name> [--role <role>]]
  rehearse drive screenshot <file.png>
  rehearse drive stop

Each answers in the drive result shape (schema/v1/drive.schema.json): 0 done, 1 failed, 2 usage.`,
  spec: { valued: [], bare: [] },
  ownGrammar: true,
  async run(args, ctx) {
    const at = Date.now();
    const parsed = parseDrive(args.positional);
    if (!parsed.ok) {
      const verb = args.positional[0];
      const commandItWas =
        verb !== undefined && (VERBS as readonly string[]).includes(verb) ? (verb as Verb) : null;
      return answer(failed(commandItWas, at, 'usage', parsed.says, null));
    }
    const { command, options } = parsed;
    const m = manifestOf(ctx);
    const driving = readDriving(m.dir);
    if (command.command === 'start') {
      if (driving)
        return answer(
          failed(
            'start',
            at,
            'usage',
            `Rehearse is already driving ${driving.service ?? 'a page'} in ${driving.checkout}: \`rehearse drive stop\` first.`,
            driving.driver,
          ),
        );
      const checkout = checkoutOf(m, options.on ?? null, ctx.cwd);
      const name = options.service ?? m.scenarios.flows.service ?? m.defaults.service;
      const svc = name ? m.services[name] : undefined;
      if (!options.piece && svc?.drive) {
        const world = options.world ?? m.defaults.world;
        let running = runningServices(m.dir).filter(
          (r) => path.resolve(r.checkout) === path.resolve(checkout),
        );
        const already = running.some((r) => r.name === svc.name);
        if (!already) {
          if (world) await applyWorld(m, world, 'before', checkout, baseVars(m, checkout, running));
          const r = await bringUp(m, svc, checkout, {
            world,
            real: new Set(),
            vars: baseVars(m, checkout, running),
            progress: ctx.progress,
          });
          release(r);
          running = [...running, r];
          if (world) await applyWorld(m, world, 'add', checkout, baseVars(m, checkout, running));
        }
        const since = new Date().toISOString();
        writeDriving(m.dir, { driver: 'service', service: svc.name, checkout, started: !already, since });
        beginWalk(m.dir, {
          driver: 'service',
          service: svc.name,
          piece: null,
          world,
          person: null,
          start: null,
          since,
        });
        const person = options.as ?? null;
        return answer({
          v: 1,
          ok: true,
          command: 'start',
          ms: Date.now() - at,
          file: null,
          tree: null,
          driver: 'service',
          said: person ? `${svc.name}'s driver signs in as no one, so it isn't ${person}.` : null,
        });
      }
      const logDir = path.join(stateDir(m.dir), 'logs');
      mkdirSync(logDir, { recursive: true });
      const log = path.join(logDir, 'drive.log');
      const out = openSync(log, 'w');
      const argv = [daemonFile, '--manifest', m.file, '--on', checkout];
      for (const key of ['service', 'piece', 'world', 'as', 'start'] as const)
        if (options[key]) argv.push(`--${key}`, options[key]!);
      const scheme = options.scheme ?? ctx.env.DRIVE_SCHEME;
      if (scheme === 'light' || scheme === 'dark') argv.push('--scheme', scheme);
      const child = spawn(process.execPath, argv, {
        cwd: checkout,
        detached: true,
        stdio: ['ignore', 'pipe', out],
      });
      closeSync(out);
      const answeredInTime = await new Promise<boolean>((resolve) => {
        let text = '';
        const timer = setTimeout(() => resolve(false), 120_000);
        child.stdout!.setEncoding('utf8').on('data', (d: string) => {
          text += d;
          if (/^ready \d+/m.test(text)) {
            clearTimeout(timer);
            resolve(true);
          }
        });
        child.on('exit', () => {
          clearTimeout(timer);
          resolve(false);
        });
      });
      child.stdout!.destroy();
      child.unref();
      if (!answeredInTime) {
        if (child.pid) endIfStillThere(-child.pid);
        let said2 = '';
        try {
          said2 = tail(readFileSync(log, 'utf8'));
        } catch {
          said2 = '';
        }
        return answer(
          failed('start', at, 'crashed', `The browser didn't start${said2 ? `: ${said2}` : '.'}`),
        );
      }
      beginWalk(m.dir, {
        driver: 'browser',
        service: options.piece ? null : (name ?? null),
        piece: options.piece ?? null,
        world: options.world ?? m.defaults.world,
        person: options.as ?? m.defaults.person,
        start: options.start ?? null,
        since: new Date().toISOString(),
      });
      return answer({
        v: 1,
        ok: true,
        command: 'start',
        ms: Date.now() - at,
        file: null,
        tree: null,
        driver: 'browser',
        said: null,
      });
    }
    if (!driving && command.command === 'stop')
      return answer({
        v: 1,
        ok: true,
        command: 'stop',
        ms: Date.now() - at,
        file: null,
        tree: null,
        driver: null,
        said: null,
      });
    if (!driving)
      return answer(
        failed(
          command.command,
          at,
          'not_running',
          'Nothing is being driven: start with `rehearse drive start`.',
          null,
        ),
      );
    if (driving.driver === 'service') {
      const svc = m.services[driving.service!]!;
      const running = runningServices(m.dir).find(
        (r) => r.name === svc.name && path.resolve(r.checkout) === path.resolve(driving.checkout),
      );
      if (command.command === 'stop') {
        if (running && driving.started) await bringDown(m, running, ctx.progress);
        forgetDriving(m.dir);
        return answer({
          v: 1,
          ok: true,
          command: 'stop',
          ms: Date.now() - at,
          file: null,
          tree: null,
          driver: 'service',
          said: null,
        });
      }
      if (command.command === 'fill')
        return answer(
          failed(
            'fill',
            at,
            'usage',
            `${svc.name}'s driver takes no fill step: click the field, then type.`,
            'service',
          ),
        );
      const cwd = svc.cwd ? path.resolve(driving.checkout, svc.cwd) : driving.checkout;
      const env = running?.env ?? {
        ...fillEnv(svc.env, {}),
        ...(svc.isolate && running?.scratch && { [svc.isolate.env]: running.scratch }),
      };
      const ran = await sh(`${svc.drive} ${driveArgv(command).map(quote).join(' ')} --json`, {
        cwd,
        env,
        timeoutMs: 120_000,
      });
      try {
        const r = {
          v: 1,
          driver: 'service',
          ...(JSON.parse(ran.stdout.trim().split('\n').at(-1) ?? '') as object),
        };
        addToWalk(m.dir, walked(command, (r as DriveResult).ok === true, 'unseen'));
        return answer(r as DriveResult);
      } catch {
        return answer(
          failed(
            command.command,
            at,
            'crashed',
            `\`${svc.drive}\` answered with no JSON: ${tail(ran.stderr || ran.stdout) || `exit ${ran.code}`}`,
            'service',
          ),
        );
      }
    }
    const headers = { 'x-rehearse-drive': driving.secret ?? '' };
    const sent =
      command.command === 'screenshot' || command.command === 'record'
        ? { ...command, file: path.resolve(ctx.cwd, command.file) }
        : command;
    try {
      if (command.command === 'stop') {
        const r = await fetch(`http://127.0.0.1:${driving.port}/`, {
          method: 'POST',
          headers,
          body: JSON.stringify(sent),
          signal: AbortSignal.timeout(30_000),
        });
        const result = (await r.json()) as DriveResult;
        await untilTheDaemonHasClosedWhatItBroughtUp(driving.pid);
        forgetDriving(m.dir);
        return answer(result);
      }
      const r = await fetch(`http://127.0.0.1:${driving.port}/`, {
        method: 'POST',
        headers,
        body: JSON.stringify(sent),
        signal: AbortSignal.timeout(120_000),
      });
      return answer((await r.json()) as DriveResult);
    } catch (error) {
      if (driving.pid && alive(driving.pid)) endIfStillThere(driving.pid);
      forgetDriving(m.dir);
      return answer(
        failed(
          command.command,
          at,
          'crashed',
          `The browser Rehearse was driving stopped answering: ${(error as Error).message}`,
        ),
      );
    }
  },
};
