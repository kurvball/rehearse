import type { KindRunner } from '../kinds/index.ts';
import type { Kind, Manifest } from '../manifest/index.ts';
import type { Scenario } from '../scenarios/index.ts';
import { chainOf } from '../worlds/index.ts';

export interface Slots {
  take(): Promise<() => void>;
}

export function slotsFor(n: number): Slots {
  let free = Math.max(1, Math.floor(n));
  const waiting: (() => void)[] = [];
  return {
    async take() {
      if (free > 0) free -= 1;
      else await new Promise<void>((resolve) => waiting.push(resolve));
      let held = true;
      return () => {
        if (!held) return;
        held = false;
        const next = waiting.shift();
        if (next) next();
        else free += 1;
      };
    },
  };
}

export interface Unit {
  at: number;
  world: string | null;
  members: Scenario[];
  runners: Map<Kind, KindRunner>;
  needed: Set<string>;
  vouched: boolean;
  holds: ReadonlySet<string>;
  holdsTheWholeCheckout: boolean;
}

const NO_SERVICE = ' no service';
const NAMES_A_SERVICE = /\{\{(?:url|[A-Za-z0-9_-]+_(?:url|port))\}\}/;

const worldBuildsSomething = (m: Manifest, world: string | null): boolean =>
  world !== null && chainOf(m, world).some((w) => w.before !== null || w.add !== null);

function signInLeansOnServices(m: Manifest): boolean {
  const commands = [
    m.signIn?.command ?? '',
    ...Object.values(m.people).map((p) => (p.token && 'command' in p.token ? p.token.command : '')),
  ];
  return commands.some((c) => NAMES_A_SERVICE.test(c));
}

function servicesNamingEachOther(m: Manifest): [string, string][] {
  const pairs: [string, string][] = [];
  for (const s of Object.values(m.services)) {
    const said = JSON.stringify([
      s,
      Object.values(m.standins).filter((x) => x.services?.includes(s.name) ?? true),
    ]);
    for (const other of Object.keys(m.services))
      if (other !== s.name && (said.includes(`{{${other}_url}}`) || said.includes(`{{${other}_port}}`)))
        pairs.push([s.name, other]);
  }
  return pairs;
}

export interface WorldToSplit {
  at: number;
  world: string | null;
  group: readonly Scenario[];
  runners: ReadonlyMap<Kind, KindRunner>;
  needed: ReadonlySet<string>;
  vouched: boolean;
  servicesOf(s: Scenario): string[];
}

export function unitsOf(m: Manifest, w: WorldToSplit): Unit[] {
  const holdsOf = (needed: ReadonlySet<string>) => new Set(needed.size ? needed : [NO_SERVICE]);
  const runnersFor = (members: readonly Scenario[]) =>
    new Map([...w.runners].filter(([kind]) => members.some((s) => s.kind === kind)));
  const builds = worldBuildsSomething(m, w.world);
  if (builds || signInLeansOnServices(m))
    return [
      {
        at: w.at,
        world: w.world,
        members: [...w.group],
        runners: new Map(w.runners),
        needed: new Set(w.needed),
        vouched: w.vouched,
        holds: holdsOf(w.needed),
        holdsTheWholeCheckout: builds,
      },
    ];
  const leader = new Map<string, string>();
  const find = (name: string): string => {
    const up = leader.get(name) ?? name;
    if (up === name) return name;
    const top = find(up);
    leader.set(name, top);
    return top;
  };
  const join = (a: string, b: string) => {
    const [x, y] = [find(a), find(b)];
    if (x !== y) leader.set(y, x);
  };
  for (const [a, b] of servicesNamingEachOther(m)) join(a, b);
  for (const s of w.group) {
    const [first, ...rest] = w.servicesOf(s);
    for (const name of rest) join(first!, name);
  }
  const byLeader = new Map<string, Scenario[]>();
  for (const s of w.group) {
    const first = w.servicesOf(s)[0];
    const key = first === undefined ? NO_SERVICE : find(first);
    byLeader.set(key, [...(byLeader.get(key) ?? []), s]);
  }
  return [...byLeader.values()].map((members) => {
    const needed = new Set(members.flatMap((s) => w.servicesOf(s)));
    return {
      at: w.at,
      world: w.world,
      members,
      runners: runnersFor(members),
      needed,
      vouched: w.vouched,
      holds: holdsOf(needed),
      holdsTheWholeCheckout: false,
    };
  });
}

const clash = (a: Unit, b: Unit): boolean =>
  a.holdsTheWholeCheckout || b.holdsTheWholeCheckout || [...a.holds].some((x) => b.holds.has(x));

export async function inTurn<T>(
  units: readonly Unit[],
  slots: Slots,
  work: (u: Unit) => Promise<T>,
  skip: (u: Unit) => boolean,
): Promise<(T | null)[]> {
  const results: (T | null)[] = units.map(() => null);
  const waiting = units.map((_, i) => i);
  const busy = new Map<number, Promise<void>>();
  const failures: unknown[] = [];
  const startable = () =>
    waiting.find(
      (i, k) =>
        ![...busy.keys()].some((j) => clash(units[i]!, units[j]!)) &&
        !waiting.slice(0, k).some((j) => clash(units[i]!, units[j]!)),
    );
  for (;;) {
    for (const i of waiting.filter((x) => skip(units[x]!) || failures.length > 0))
      waiting.splice(waiting.indexOf(i), 1);
    const next = startable();
    if (next === undefined) {
      if (busy.size === 0) break;
      await Promise.race(busy.values());
      continue;
    }
    const free = await slots.take();
    if (skip(units[next]!) || failures.length > 0) {
      free();
      continue;
    }
    waiting.splice(waiting.indexOf(next), 1);
    busy.set(
      next,
      work(units[next]!)
        .then(
          (r) => void (results[next] = r),
          (error: unknown) => void failures.push(error),
        )
        .finally(() => {
          free();
          busy.delete(next);
        }),
    );
  }
  if (failures.length > 0) throw failures[0];
  return results;
}
