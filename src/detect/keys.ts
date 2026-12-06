import path from 'node:path';
import type { Finding } from './finding.ts';
import { readText, within, type Repository } from './repository.ts';
import { FILE_LIKE } from './scripts.ts';
import type { Service } from './services.ts';

export interface DetectedKey {
  name: string;
  env: string;
  from: string;
  onlyNamed: boolean;
  services: string[];
}

const ENV_NAME = '[A-Z_][A-Z0-9_]*';
const READS = [
  new RegExp(`process\\.env\\.(${ENV_NAME})\\b`, 'g'),
  new RegExp(`process\\.env\\[\\s*['"\`](${ENV_NAME})['"\`]\\s*\\]`, 'g'),
  new RegExp(`(?:import\\.meta|Bun)\\.env\\.(${ENV_NAME})\\b`, 'g'),
  new RegExp(`Deno\\.env\\.get\\(\\s*['"\`](${ENV_NAME})['"\`]`, 'g'),
];
const TAKEN_APART = /\{([^{}]*)\}\s*=\s*process\.env\b/g;
const SET_IN_AN_EXAMPLE = new RegExp(`^\\s*(?:export\\s+)?(${ENV_NAME})\\s*=`, 'gm');
const AN_EXAMPLE_ENV_FILE = /^(?:\.env(?:\.[\w-]+)*\.(?:example|sample|template|dist)|example\.env)$/;
const NOT_THE_APP =
  /(?:^|\/)(?:test|tests|__tests__|fixtures|e2e|examples)\/|\.(?:test|spec|stories)\.[^/]+$/;
const SOURCES_READ = 400;

const and = (items: readonly string[]): string =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

const LAST_WORD_OF_A_SECRET = new Set([
  'KEY',
  'SECRET',
  'TOKEN',
  'PASSWORD',
  'PASSWD',
  'PASS',
  'CREDENTIAL',
  'CREDENTIALS',
]);
const MEANT_TO_BE_SEEN = new Set(['PUBLIC', 'PUBLISHABLE']);

export function looksSecret(env: string): boolean {
  const words = env.split('_').filter(Boolean);
  return LAST_WORD_OF_A_SECRET.has(words.at(-1) ?? '') && !words.some((w) => MEANT_TO_BE_SEEN.has(w));
}

export const keyNameOf = (env: string): string =>
  env
    .toLowerCase()
    .replace(/_+/g, '-')
    .replace(/^-+|-+$/g, '') || 'key';

function namesRead(text: string): string[] {
  const names = READS.flatMap((re) => [...text.matchAll(re)].map((m) => m[1]!));
  for (const m of text.matchAll(TAKEN_APART))
    for (const part of m[1]!.split(',')) {
      const name = /^\s*(?:\.\.\.)?\s*([A-Z_][A-Z0-9_]*)\b/.exec(part)?.[1];
      if (name) names.push(name);
    }
  return names;
}

const namesSetIn = (text: string): string[] => [...text.matchAll(SET_IN_AN_EXAMPLE)].map((m) => m[1]!);

function filesOf(repo: Repository, s: Service): string[] {
  const others = repo.packages.map((p) => p.dir).filter((d) => d !== s.pkg.dir && within(s.pkg.dir, d));
  return repo.files.filter(
    (f) => within(s.pkg.dir, f) && !others.some((d) => within(d, f)) && !NOT_THE_APP.test(f),
  );
}

interface Seen {
  env: string;
  from: string;
  onlyNamed: boolean;
  service: string;
}

function seenBy(repo: Repository, s: Service): Seen[] {
  const files = filesOf(repo, s);
  const out: Seen[] = [];
  for (const file of files.filter((f) => FILE_LIKE.test(f)).slice(0, SOURCES_READ)) {
    const text = readText(path.join(repo.root, file));
    if (text !== null)
      for (const env of namesRead(text)) out.push({ env, from: file, onlyNamed: false, service: s.name });
  }
  for (const file of files.filter((f) => AN_EXAMPLE_ENV_FILE.test(path.posix.basename(f)))) {
    const text = readText(path.join(repo.root, file));
    if (text !== null)
      for (const env of namesSetIn(text)) out.push({ env, from: file, onlyNamed: true, service: s.name });
  }
  return out.filter((x) => looksSecret(x.env) && !(x.env in s.env));
}

export function keysOf(
  repo: Repository,
  services: readonly Service[],
): { keys: DetectedKey[]; findings: Finding[] } {
  const byEnv = new Map<string, DetectedKey>();
  for (const seen of services.flatMap((s) => seenBy(repo, s))) {
    const known = byEnv.get(seen.env);
    if (!known)
      byEnv.set(seen.env, {
        name: keyNameOf(seen.env),
        env: seen.env,
        from: seen.from,
        onlyNamed: seen.onlyNamed,
        services: [seen.service],
      });
    else if (!known.services.includes(seen.service)) known.services.push(seen.service);
  }
  const keys = [...byEnv.values()].sort((a, b) => a.name.localeCompare(b.name));
  const taken = new Set<string>();
  for (const k of keys) {
    let name = k.name;
    for (let n = 2; taken.has(name); n += 1) name = `${k.name}-${n}`;
    k.name = name;
    taken.add(name);
  }
  const findings: Finding[] = keys.map((k) => ({
    kind: 'key',
    name: k.name,
    from: k.from,
    written: true,
    why: k.onlyNamed
      ? `${k.env}, which ${k.from} names for ${and(k.services)}`
      : `${k.env}, which ${and(k.services)} ${k.services.length === 1 ? 'reads' : 'read'}`,
    next: `Keep it on this computer with rehearse keys add ${k.name}, or say where it is with from: op://…`,
  }));
  return { keys, findings };
}
