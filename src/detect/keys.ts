import path from 'node:path';
import type { Finding } from './finding.ts';
import { readText, within, type Repository } from './repository.ts';
import type { Service } from './services.ts';

export interface DetectedKey {
  name: string;
  env: string;
  from: string;
  onlyNamed: boolean;
  services: string[];
}

const ENV_NAME = '[A-Z][A-Z0-9_]*';
const WITHOUT_A_FALLBACK = '(?!\\s*(?:\\?\\?|\\|\\||\\?|=(?!=)))';
const READS = [
  new RegExp(`process\\.env\\.(${ENV_NAME})\\b${WITHOUT_A_FALLBACK}`, 'g'),
  new RegExp(`process\\.env\\[\\s*['"\`](${ENV_NAME})['"\`]\\s*\\]${WITHOUT_A_FALLBACK}`, 'g'),
  new RegExp(`(?:import\\.meta|Bun)\\.env\\.(${ENV_NAME})\\b${WITHOUT_A_FALLBACK}`, 'g'),
  new RegExp(`Deno\\.env\\.get\\(\\s*['"\`](${ENV_NAME})['"\`]\\s*\\)${WITHOUT_A_FALLBACK}`, 'g'),
];
const TAKEN_APART = /\{([^{}]*)\}\s*=\s*process\.env\b/g;
const TAKEN_WITHOUT_A_DEFAULT = new RegExp(`^\\s*(${ENV_NAME})\\s*(?::\\s*[A-Za-z_$][\\w$]*\\s*)?$`);
const SET_IN_AN_EXAMPLE = new RegExp(`^\\s*(?:export\\s+)?(${ENV_NAME})\\s*=`, 'gm');
const AN_EXAMPLE_ENV_FILE = /^\.env(?:\.[\w-]+)?\.(?:example|sample|template)$/;
const RUNS_WITH_THE_APP = /^(?:[^/]+|(?:src|app|pages|server|lib|api|routes)\/.+)$/;
const NOT_THE_APP =
  /(?:^|\/)(?:test|tests|__tests__|__mocks__|fixtures|e2e|examples)\/|\.(?:test|spec|stories|config)\.[^/]+$/;
const READ_AS_CODE = /\.(?:[cm]?[jt]s|tsx|jsx|astro|vue|svelte)$/;
const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//g;
const LINE_COMMENT = /(^|[\s;{}(),])\/\/.*$/gm;
const SOURCES_READ = 400;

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
const A_KEY_THAT_NAMES_DATA = new Set([
  'SORT',
  'PARTITION',
  'PRIMARY',
  'FOREIGN',
  'IDEMPOTENCY',
  'DEDUP',
  'DEDUPE',
  'CACHE',
  'HASH',
  'ROUTING',
  'LOCK',
  'QUEUE',
  'OBJECT',
  'BUCKET',
  'STORAGE',
  'FILE',
  'INDEX',
  'LOOKUP',
  'SHARD',
  'TABLE',
  'ROW',
  'COLUMN',
  'NAMESPACE',
]);

const and = (items: readonly string[]): string =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

export function looksSecret(env: string): boolean {
  const words = env.split('_').filter(Boolean);
  const last = words.at(-1) ?? '';
  if (!LAST_WORD_OF_A_SECRET.has(last) || words.some((w) => MEANT_TO_BE_SEEN.has(w))) return false;
  return !(last === 'KEY' && A_KEY_THAT_NAMES_DATA.has(words.at(-2) ?? ''));
}

export const keyNameOf = (env: string): string =>
  env
    .toLowerCase()
    .replace(/_+/g, '-')
    .replace(/^-+|-+$/g, '');

function namesRead(code: string): string[] {
  const text = code.replace(BLOCK_COMMENT, '').replace(LINE_COMMENT, '$1');
  const names = READS.flatMap((re) => [...text.matchAll(re)].map((m) => m[1]!));
  for (const m of text.matchAll(TAKEN_APART))
    for (const part of m[1]!.split(',')) {
      const name = TAKEN_WITHOUT_A_DEFAULT.exec(part)?.[1];
      if (name) names.push(name);
    }
  return names;
}

const namesSetIn = (text: string): string[] => [...text.matchAll(SET_IN_AN_EXAMPLE)].map((m) => m[1]!);

function filesOf(repo: Repository, s: Service): string[] {
  const dir = s.pkg.dir;
  const others = repo.packages.map((p) => p.dir).filter((d) => d !== dir && within(dir, d));
  return repo.files
    .filter((f) => within(dir, f) && !others.some((d) => within(d, f)))
    .map((f) => (dir ? f.slice(dir.length + 1) : f))
    .filter((f) => RUNS_WITH_THE_APP.test(f) && !NOT_THE_APP.test(f));
}

interface Seen {
  env: string;
  from: string;
  onlyNamed: boolean;
  service: string;
}

function seenBy(repo: Repository, s: Service): Seen[] {
  const inRepo = (f: string) => (s.pkg.dir ? `${s.pkg.dir}/${f}` : f);
  const files = filesOf(repo, s);
  const out: Seen[] = [];
  for (const file of files.filter((f) => READ_AS_CODE.test(f)).slice(0, SOURCES_READ)) {
    const text = readText(path.join(repo.root, inRepo(file)));
    if (text !== null)
      for (const env of namesRead(text))
        out.push({ env, from: inRepo(file), onlyNamed: false, service: s.name });
  }
  for (const file of files.filter((f) => AN_EXAMPLE_ENV_FILE.test(f))) {
    const text = readText(path.join(repo.root, inRepo(file)));
    if (text !== null)
      for (const env of namesSetIn(text))
        out.push({ env, from: inRepo(file), onlyNamed: true, service: s.name });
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
  const keys = [...byEnv.values()].sort((a, b) => (a.env < b.env ? -1 : a.env > b.env ? 1 : 0));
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
