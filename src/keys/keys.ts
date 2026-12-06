import { closeSync, openSync, readFileSync, writeSync } from 'node:fs';
import { RehearseError } from '../errors.ts';
import type { Key, Manifest, Service } from '../manifest/index.ts';
import { storeOf } from './store.ts';
import { ask, firstLine } from './tool.ts';

export const SHORTEST_KEY = 8;

const SAYS_LIVE = /(?:^|[^a-z0-9])(?:live|prod|production)(?:[^a-z0-9]|$)/i;

export const looksLive = (text: string): boolean => SAYS_LIVE.test(text);

const givenHere = new Map<string, string>();

export function withoutKeys(text: string): string {
  let out = text;
  for (const [value, name] of [...givenHere].sort(([a], [b]) => b.length - a.length))
    out = out.split(value).join(`{{key:${name}}}`);
  return out;
}

export function withoutKeysDeep<T>(value: T): T {
  if (givenHere.size === 0) return value;
  const walk = (v: unknown): unknown =>
    typeof v === 'string'
      ? withoutKeys(v)
      : Array.isArray(v)
        ? v.map(walk)
        : v && typeof v === 'object'
          ? Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, walk(x)]))
          : v;
  return walk(value) as T;
}

export function maskKeysIn(file: string): void {
  if (givenHere.size === 0) return;
  let fd: number;
  try {
    fd = openSync(file, 'r+');
  } catch {
    return;
  }
  try {
    const text = readFileSync(fd);
    for (const value of givenHere.keys()) {
      const bytes = Buffer.from(value);
      for (let at = text.indexOf(bytes); at !== -1; at = text.indexOf(bytes, at + bytes.length))
        writeSync(fd, Buffer.alloc(bytes.length, '*'), 0, bytes.length, at);
    }
  } finally {
    closeSync(fd);
  }
}

export type KeyState = 'found' | 'missing' | 'live' | 'short' | 'unreadable';

export interface KeyLook {
  state: KeyState;
  says: string;
  value: string | null;
}

async function fromManager(k: Key): Promise<KeyLook> {
  const a = await ask('op', ['read', '--no-newline', k.from!]);
  if (a.code === 0) return judged(k, a.out);
  return {
    state: 'unreadable',
    value: null,
    says: a.missing
      ? `It comes from ${k.from}, read through 1Password's \`op\`, which isn't installed here.`
      : `1Password's \`op\` couldn't read it from ${k.from}: ${firstLine(a.err) || `exit ${a.code}`}.`,
  };
}

function judged(k: Key, value: string): KeyLook {
  const add = k.from ? `Change it in ${k.from}` : `Add a test key with \`rehearse keys add ${k.name}\``;
  if (value === '')
    return {
      state: 'missing',
      value: null,
      says: `It's empty ${k.from ? `in ${k.from}` : 'on this computer'}. ${add}.`,
    };
  if (looksLive(value))
    return {
      state: 'live',
      value: null,
      says: `It looks live: it says live or production, and Rehearse gives services test keys only. ${add}.`,
    };
  if (value.length < SHORTEST_KEY)
    return {
      state: 'short',
      value: null,
      says: `It's ${value.length} characters, and a key has at least ${SHORTEST_KEY}, so Rehearse can keep it out of what it prints. ${add}.`,
    };
  return { state: 'found', value, says: "It's there." };
}

export async function lookUp(k: Key): Promise<KeyLook> {
  if (k.from && looksLive(k.from))
    return {
      state: 'live',
      value: null,
      says: `It comes from ${k.from}, which names a live or production key, and Rehearse gives services test keys only.`,
    };
  if (k.from) return fromManager(k);
  try {
    const value = await storeOf().read(k.name);
    if (value === null)
      return {
        state: 'missing',
        value: null,
        says: `It isn't kept on this computer: add it with \`rehearse keys add ${k.name}\`.${k.find ? ` Where to find it: ${k.find}` : ''}`,
      };
    return judged(k, value);
  } catch (error) {
    return { state: 'unreadable', value: null, says: (error as Error).message };
  }
}

const CODES: Readonly<Record<Exclude<KeyState, 'found'>, string>> = {
  missing: 'no_key',
  live: 'live_key',
  short: 'key',
  unreadable: 'key',
};

export async function knowKeys(m: Manifest, s: Service): Promise<void> {
  for (const name of new Set(Object.values(s.keys))) {
    const look = await lookUp(m.keys[name]!);
    if (look.state === 'found') givenHere.set(look.value!, name);
  }
}

export async function keysFor(m: Manifest, s: Service): Promise<Record<string, string>> {
  const given: Record<string, string> = {};
  for (const [env, name] of Object.entries(s.keys)) {
    const look = await lookUp(m.keys[name]!);
    if (look.state !== 'found')
      throw new RehearseError(CODES[look.state], `${s.name} needs the key ${name}. ${look.says}`);
    givenHere.set(look.value!, name);
    given[env] = look.value!;
  }
  return given;
}

export async function keep(k: Key, value: string): Promise<void> {
  if (k.from)
    throw new RehearseError(
      'usage',
      `${k.name} comes from ${k.from}: add or change it there, not on this computer.`,
      { exit: 2 },
    );
  if (!/^[\x21-\x7e]+$/.test(value))
    throw new RehearseError(
      'key',
      `Rehearse doesn't keep ${k.name}: a key it keeps is letters, digits and punctuation, with no spaces, control characters or other alphabets.`,
    );
  const look = judged(k, value);
  if (look.state !== 'found')
    throw new RehearseError(CODES[look.state], `Rehearse doesn't keep ${k.name}. ${look.says}`);
  await storeOf().keep(k.name, value);
}
