import path from 'node:path';
import type { Command } from './command.ts';
import { checkoutOf, manifestOf, said } from './command.ts';
import { many, one } from '../args.ts';
import { RehearseError } from '../errors.ts';
import {
  bringDown,
  bringUp,
  handoverSettled,
  liveServices,
  makeRoom,
  release,
  runningServices,
  upFromAnotherCopy,
  type Running,
} from '../services/index.ts';
import { copiesFor, refsOf, rootsOf } from '../repositories/index.ts';
import { baseVars } from '../run/index.ts';
import { applyWorld } from '../worlds/index.ts';
import { overlay } from '../git/index.ts';
import { upOrder, withWhatTheyName } from '../manifest/index.ts';

const rowOf = (r: Running) => ({
  name: r.name,
  checkout: r.checkout,
  url: r.url,
  port: r.port,
  pid: r.pid,
  since: r.since,
  standins: r.standins,
});

export const up: Command = {
  name: 'up',
  summary: 'Brings services up and leaves them running, with a world built on them.',
  usage:
    'rehearse up [<service>…] [--on <checkout>] [--repository <name=ref|folder>]… [--world <name>] [--real <stand-in>]… [--json]',
  spec: { valued: ['on', 'repository', 'world', 'real'], bare: [] },
  async run(args, ctx) {
    const m = manifestOf(ctx);
    const checkout = checkoutOf(m, one(args, 'on'), ctx.cwd);
    const asked = args.positional.length ? args.positional : Object.keys(m.services);
    for (const n of asked)
      if (!m.services[n])
        throw new RehearseError(
          'no_service',
          `There is no service “${n}”: there is ${Object.keys(m.services).join(', ') || 'none'}.`,
        );
    const names = withWhatTheyName(m, asked);
    const world = one(args, 'world') ?? m.defaults.world;
    overlay(m, checkout);
    await makeRoom(m, checkout, ctx.progress);
    const roots = rootsOf(
      await copiesFor(m, refsOf(many(args, 'repository'), 'repository'), checkout, ctx.progress, ctx.cwd),
    );
    let running = await liveServices(m, checkout);
    for (const r of running.filter((x) => names.includes(x.name))) {
      const another = upFromAnotherCopy(m, r, roots);
      if (another) throw new RehearseError('service', another);
    }
    const fresh = names.filter((n) => !running.some((r) => r.name === n));
    if (world && fresh.length) await applyWorld(m, world, 'before', checkout, baseVars(m, checkout, running));
    for (const n of fresh) {
      const r = await bringUp(m, m.services[n]!, checkout, {
        world,
        real: new Set(many(args, 'real')),
        vars: baseVars(m, checkout, running),
        roots,
        progress: ctx.progress,
      });
      running = [...running, r];
    }
    await Promise.all(
      running.filter((r) => m.services[r.name]?.drive || m.services[r.name]?.attach).map(handoverSettled),
    );
    for (const r of running) release(r);
    if (world && fresh.length) await applyWorld(m, world, 'add', checkout, baseVars(m, checkout, running));
    const out = {
      v: 1 as const,
      checkout,
      world,
      services: running.filter((r) => names.includes(r.name)).map(rowOf),
    };
    return said(
      out,
      `${out.services.map((s) => `${s.name} is up${s.url ? ` at ${s.url}` : ''} (pid ${s.pid})`).join('\n')}\n${world ? `World: ${world}.\n` : ''}Stop with \`rehearse down\`.\n`,
    );
  },
};

export const down: Command = {
  name: 'down',
  summary: 'Stops services Rehearse brought up: in one checkout, or everywhere with --all.',
  usage: 'rehearse down [<service>…] [--on <checkout>] [--all] [--json]',
  spec: { valued: ['on'], bare: ['all'] },
  async run(args, ctx) {
    const m = manifestOf(ctx);
    const all = args.flags.has('all');
    const checkout = all ? null : checkoutOf(m, one(args, 'on'), ctx.cwd);
    const these = runningServices(m.dir).filter(
      (r) =>
        (checkout === null || path.resolve(r.checkout) === path.resolve(checkout)) &&
        (args.positional.length === 0 || args.positional.includes(r.name)),
    );
    const order = upOrder(m);
    const namersFirst = these.toSorted((a, b) => order.indexOf(b.name) - order.indexOf(a.name));
    for (const r of namersFirst) await bringDown(m, r, ctx.progress);
    const out = { v: 1 as const, checkout, world: null, services: these.map(rowOf) };
    return said(
      out,
      these.length
        ? `${these.map((r) => `${r.name} is down (${r.checkout})`).join('\n')}\n`
        : 'Nothing Rehearse brought up is running.\n',
    );
  },
};
