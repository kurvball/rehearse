import { RehearseError } from '../errors.ts';
import { fill, upOrder, type Manifest } from '../manifest/index.ts';
import { signIn } from '../people/index.ts';
import { applyWorld, baseVars } from '../run/index.ts';
import { rootsOf, type Copies } from '../repositories/index.ts';
import {
  bringDown,
  bringUp,
  liveServices,
  makeRoom,
  upFromAnotherCopy,
  type Running,
} from '../services/index.ts';
import type { Side } from './http.ts';

export interface SideSession {
  side: Side;
  checkout: string;
  world: string | null;
  started: Running[];
  running: Running[];
  tokens: Record<string, string>;
  variables: Record<string, string>;
}

export interface ServicesForSending {
  upOnlyOn(side: Side, world: string | null): Promise<SideSession>;
  takeDown(): Promise<void>;
  tokens(): Record<string, string>;
}

export function servicesForSending(
  m: Manifest,
  checkoutOf: (side: Side) => Promise<string>,
  copiesOn: (side: Side) => Promise<Copies>,
  progress: (line: string) => void,
): ServicesForSending {
  let session: SideSession | null = null;
  const takeDown = async () => {
    const s = session;
    session = null;
    if (s) for (const r of s.started.toReversed()) await bringDown(m, r, progress);
  };
  const upOnlyOn = async (side: Side, world: string | null): Promise<SideSession> => {
    const checkout = await checkoutOf(side);
    if (session && session.side === side && session.world === world) return session;
    await takeDown();
    await makeRoom(m, checkout, progress);
    const roots = rootsOf(await copiesOn(side));
    let running = await liveServices(m, checkout);
    const fromAnotherCopy = running.map((r) => upFromAnotherCopy(m, r, roots)).find(Boolean);
    if (fromAnotherCopy) throw new RehearseError('service', fromAnotherCopy);
    const already = running.find((r) => (r.world ?? null) !== world);
    if (already)
      throw new RehearseError(
        'service',
        `${already.name} is already up on the ${side} with ${already.world ? `the world ${already.world}` : 'no world'}: bring it down with rehearse down to send in ${world ? `the world ${world}` : 'no world'}.`,
      );
    const started: Running[] = [];
    try {
      const inOrder = upOrder(m).map((name) => m.services[name]!);
      const fresh = inOrder.some((s) => !running.some((r) => r.name === s.name));
      if (world && fresh) await applyWorld(m, world, 'before', checkout, baseVars(m, checkout, running));
      for (const s of inOrder) {
        if (running.some((r) => r.name === s.name)) continue;
        const r = await bringUp(m, s, checkout, {
          world,
          real: new Set(),
          vars: baseVars(m, checkout, running),
          roots,
          progress,
        });
        started.push(r);
        running = [...running, r];
      }
      if (world && started.length)
        await applyWorld(m, world, 'add', checkout, baseVars(m, checkout, running));
      const vars = baseVars(m, checkout, running);
      const signed =
        m.signIn || Object.values(m.people).some((p) => p.token)
          ? await signIn(m, { cwd: checkout, env: {}, fill: (t) => fill(t, vars) })
          : null;
      session = {
        side,
        checkout,
        world,
        started,
        running,
        tokens: signed?.tokens ?? {},
        variables: { ...vars, ...signed?.variables },
      };
      return session;
    } catch (error) {
      for (const r of started.toReversed()) await bringDown(m, r, progress).catch(() => undefined);
      throw error;
    }
  };
  return { upOnlyOn, takeDown, tokens: () => session?.tokens ?? {} };
}
