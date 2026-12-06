import { RehearseError } from '../errors.ts';
import type { Key, Manifest } from '../manifest/index.ts';
import { keep, lookUp, type KeyLook, type KeyState } from './keys.ts';
import { storeOf } from './store.ts';

export interface KeyRow {
  name: string;
  from: string | null;
  find: string | null;
  services: { service: string; env: string }[];
  state?: KeyState;
  says?: string;
}

export interface KeysOut {
  v: 1;
  kept: string;
  keys: KeyRow[];
}

function rowOf(m: Manifest, k: Key, look: KeyLook | null): KeyRow {
  return {
    name: k.name,
    from: k.from,
    find: k.find,
    services: Object.values(m.services).flatMap((s) =>
      Object.entries(s.keys)
        .filter(([, name]) => name === k.name)
        .map(([env]) => ({ service: s.name, env })),
    ),
    ...(look && { state: look.state, says: look.says }),
  };
}

export async function keysOut(m: Manifest, o: { check?: boolean } = {}): Promise<KeysOut> {
  const keys: KeyRow[] = [];
  for (const k of Object.values(m.keys)) keys.push(rowOf(m, k, o.check ? await lookUp(k) : null));
  return { v: 1, kept: storeOf().called, keys };
}

export function keyNamed(m: Manifest, name: string): Key {
  const k = m.keys[name];
  if (!k)
    throw new RehearseError(
      'no_key',
      `The manifest names no key “${name}”${Object.keys(m.keys).length ? `: it names ${Object.keys(m.keys).join(', ')}` : ''}.`,
    );
  return k;
}

export async function keepKey(m: Manifest, name: string, value: string): Promise<KeysOut> {
  const k = keyNamed(m, name);
  await keep(k, value);
  return { v: 1, kept: storeOf().called, keys: [rowOf(m, k, await lookUp(k))] };
}
