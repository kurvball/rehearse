import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { RehearseError } from '../errors.ts';
import { validate } from '../schema.ts';
import type {
  Env,
  Key,
  Manifest,
  PathEntry,
  Person,
  RawKey,
  RawManifest,
  RawPaths,
  RawReady,
  RawRepository,
  RawService,
  Ready,
  Repository,
  Scenarios,
  Service,
  Standin,
  World,
} from './types.ts';
import { INBOX, inboxService } from './inbox.ts';
import { NamedInACircle, upOrder } from './order.ts';
import { readYaml } from './yaml.ts';

export const INERT_BY_DEFAULT: readonly string[] = [
  '.changeset/*.md',
  '.github/workflows/**',
  '.github/ISSUE_TEMPLATE/**',
  '.github/PULL_REQUEST_TEMPLATE*',
  '.github/CODEOWNERS',
  '.github/dependabot.yml',
  '.vscode/**',
  '.idea/**',
  '*.md',
  'LICENSE',
  'LICENSE.*',
];

export const MANIFEST_FILE = 'rehearse.yaml';
export const MANIFEST_VARIABLE = 'REHEARSE_MANIFEST';

const isFile = (file: string): boolean => {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
};

export function findManifest(
  cwd: string,
  given: string | null,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const named = given ?? (env[MANIFEST_VARIABLE]?.trim() || null);
  if (named) {
    const file = path.resolve(cwd, named);
    const inside = existsSync(file) && statSync(file).isDirectory() ? path.join(file, MANIFEST_FILE) : file;
    if (!isFile(inside)) throw new RehearseError('no_manifest', `There is no manifest at ${inside}.`);
    return inside;
  }
  for (let at = path.resolve(cwd); ; at = path.dirname(at)) {
    const file = path.join(at, MANIFEST_FILE);
    if (isFile(file)) return file;
    if (path.dirname(at) === at) break;
  }
  throw new RehearseError(
    'no_manifest',
    `No ${MANIFEST_FILE} here or in a folder above ${cwd}. Write one with \`rehearse init\`, or name one with --manifest.`,
  );
}

const strings = (env: Env | undefined): Record<string, string> =>
  Object.fromEntries(Object.entries(env ?? {}).map(([k, v]) => [k, String(v)]));

function readyOf(ready: RawReady | undefined): Ready {
  if (ready === undefined) return null;
  if (typeof ready === 'string') return /^https?:\/\//.test(ready) ? { http: ready } : { command: ready };
  if (ready.http !== undefined) return { http: ready.http };
  if (ready.command !== undefined) return { command: ready.command };
  if (ready.log !== undefined) return { log: ready.log };
  return null;
}

function serviceOf(name: string, s: RawService): Service {
  const port = s.port ?? null;
  return {
    name,
    describe: s.describe ?? null,
    up: s.up,
    cwd: s.cwd ?? null,
    port,
    url: s.url ?? (port !== null ? 'http://127.0.0.1:{{port}}' : null),
    ready: readyOf(s.ready),
    timeoutMs: Math.round((s.timeout ?? 60) * 1000),
    down: s.down ?? null,
    env: strings(s.env),
    isolate: s.isolate ?? null,
    drive: s.drive ?? null,
    attach: s.attach ?? null,
    keys: s.keys ?? {},
    repository: s.repository ?? null,
  };
}

const AN_ADDRESS = /^(?:[a-z][a-z0-9+.-]*:\/\/|[\w.-]+@[\w.-]+:|[\w-]+(?:\.[\w-]+)+:)/i;

function repositoryOf(dir: string, name: string, r: RawRepository): Repository {
  const from = AN_ADDRESS.test(r.from) ? r.from : path.resolve(dir, r.from.replace(/^~(?=[\\/])/, homedir()));
  return { name, from, base: r.base ?? null, prepare: r.prepare ?? null };
}

function keyOf(name: string, k: RawKey): Key {
  if (k === null) return { name, from: null, find: null };
  if (typeof k === 'string') return { name, from: k, find: null };
  return { name, from: k.from ?? null, find: k.find ?? null };
}

const fromOf = (glob: string): PathEntry['from'] =>
  glob.startsWith('./') || glob.startsWith('../') ? 'manifest' : 'checkout';

function pathsOf(raw: RawPaths | undefined): PathEntry[] {
  return (raw ?? []).map((p) =>
    typeof p === 'string'
      ? { glob: p, from: fromOf(p), covers: [] }
      : { glob: p.path, from: fromOf(p.path), covers: p.covers ?? [] },
  );
}

function block<T extends object>(
  raw: RawPaths | ({ paths: RawPaths } & T) | undefined,
): { paths: PathEntry[] } & Partial<T> {
  if (raw === undefined) return { paths: [] } as unknown as { paths: PathEntry[] } & Partial<T>;
  if (Array.isArray(raw)) return { paths: pathsOf(raw) } as unknown as { paths: PathEntry[] } & Partial<T>;
  const { paths, ...rest } = raw;
  return { ...(rest as unknown as Partial<T>), paths: pathsOf(paths) };
}

function scenariosOf(raw: RawManifest['scenarios']): Scenarios {
  return {
    pieces: block(raw?.pieces),
    flows: block(raw?.flows),
    calls: block(raw?.calls),
    files: block(raw?.files),
  };
}

function refuse(file: string, line: number | undefined, says: string): never {
  const where = line ? `${path.basename(file)}:${line}` : path.basename(file);
  throw new RehearseError('manifest', `${where}: ${says}`, { file, ...(line !== undefined && { line }) });
}

function checkWhatTheSchemaCant(m: Manifest): void {
  const at = (where: string[], key?: string) => m.lineOf(where, key);
  const services = Object.keys(m.services);
  const named = (kind: string, name: string, known: string[], where: string[]) => {
    if (!known.includes(name))
      refuse(
        m.file,
        at(where),
        `${kind} “${name}” isn't declared${known.length ? `: there is ${known.map((k) => `“${k}”`).join(', ')}` : ''}.`,
      );
  };
  for (const w of Object.values(m.worlds)) {
    if (w.extends !== null)
      named('The world', w.extends, Object.keys(m.worlds), ['worlds', w.name, 'extends']);
    const seen = [w.name];
    for (let next = w.extends; next !== null; next = m.worlds[next]?.extends ?? null) {
      if (seen.includes(next))
        refuse(
          m.file,
          at(['worlds', w.name]),
          `the worlds extend in a circle: ${[...seen, next].join(' → ')}.`,
        );
      seen.push(next);
    }
  }
  for (const s of Object.values(m.standins))
    for (const [i, svc] of (s.services ?? []).entries())
      named('The service', svc, services, ['standins', s.name, 'services', String(i)]);
  if (m.signIn?.service) named('The service', m.signIn.service, services, ['signIn', 'service']);
  const d = m.raw.defaults ?? {};
  if (d.service) named('The service', d.service, services, ['defaults', 'service']);
  if (d.world) named('The world', d.world, Object.keys(m.worlds), ['defaults', 'world']);
  if (d.person) named('The person', d.person, Object.keys(m.people), ['defaults', 'person']);
  if (m.scenarios.flows.service)
    named('The service', m.scenarios.flows.service, services, ['scenarios', 'flows', 'service']);
  if (m.scenarios.calls.service)
    named('The service', m.scenarios.calls.service, services, ['scenarios', 'calls', 'service']);
  const defaults = (kind: string, all: { name: string; default: boolean }[], where: string) => {
    const marked = all.filter((x) => x.default);
    if (marked.length > 1)
      refuse(
        m.file,
        at([where, marked[1]!.name]),
        `only one ${kind} can be the default; ${marked.map((x) => x.name).join(' and ')} both are.`,
      );
  };
  defaults('person', Object.values(m.people), 'people');
  defaults('world', Object.values(m.worlds), 'worlds');
  for (const s of Object.values(m.services))
    if (s.repository !== null)
      named('The repository', s.repository, Object.keys(m.repositories), ['services', s.name, 'repository']);
  for (const s of Object.values(m.services)) {
    if (s.attach === null) continue;
    if (s.drive !== null)
      refuse(
        m.file,
        at(['services', s.name, 'attach']),
        `${s.name} has both a driver and attach: a service is driven one way, so give it one of them.`,
      );
    if (s.url === null)
      refuse(
        m.file,
        at(['services', s.name, 'attach']),
        `${s.name} is attached to over the DevTools protocol at its url, and it has none: give it a port, or a url.`,
      );
  }
  for (const s of Object.values(m.services))
    for (const [env, key] of Object.entries(s.keys)) {
      named('The key', key, Object.keys(m.keys), ['services', s.name, 'keys', env]);
      const alsoFrom =
        env in s.env
          ? 'its env'
          : env === 'PORT' || env === 'REHEARSE_SCRATCH' || env === s.isolate?.env
            ? 'Rehearse'
            : Object.values(m.standins).find(
                (x) =>
                  (x.services === null || x.services.includes(s.name)) &&
                  (env in x.env || env in (x.real?.env ?? {})),
              )?.name;
      if (alsoFrom)
        refuse(
          m.file,
          at(['services', s.name, 'keys', env]),
          `${s.name} gets ${env} from both ${alsoFrom.includes(' ') || alsoFrom === 'Rehearse' ? alsoFrom : `the stand-in ${alsoFrom}`} and its keys: give it one of them.`,
        );
    }
  try {
    upOrder(m);
  } catch (error) {
    if (!(error instanceof NamedInACircle)) throw error;
    refuse(m.file, at(['services', error.circle[0]!]), error.message);
  }
  for (const [i, rule] of [...m.setAside.keys, ...m.setAside.values].entries()) {
    try {
      void new RegExp(rule);
    } catch {
      refuse(m.file, at(['setAside']), `the rule “${rule}” (number ${i + 1}) isn't a regular expression.`);
    }
  }
}

export function manifestFrom(text: string, file: string): Manifest {
  const read = readYaml(text, file);
  const raw = (read.value ?? {}) as RawManifest;
  const invalid = validate('manifest', raw);
  if (invalid.length) {
    const first = invalid[0]!;
    refuse(file, read.lineOf(first.at, first.key), first.says);
  }
  const dir = path.dirname(file);
  const services = Object.fromEntries(
    Object.entries(raw.services ?? {}).map(([n, s]) => [n, serviceOf(n, s)]),
  );
  const people: Record<string, Person> = Object.fromEntries(
    Object.entries(raw.people ?? {}).map(([name, p]) => [
      name,
      {
        name,
        describe: p.describe ?? null,
        real: p.real ?? 'local',
        default: p.default ?? false,
        token: p.token?.command ? { command: p.token.command } : p.token?.env ? { env: p.token.env } : null,
        browser: p.browser ?? null,
      },
    ]),
  );
  const worlds: Record<string, World> = Object.fromEntries(
    Object.entries(raw.worlds ?? {}).map(([name, w]) => [
      name,
      {
        name,
        describe: w.describe ?? null,
        extends: w.extends ?? null,
        add: w.add ?? null,
        before: w.before ?? null,
        default: w.default ?? false,
      },
    ]),
  );
  const standins: Record<string, Standin> = Object.fromEntries(
    Object.entries(raw.standins ?? {}).map(([name, s]) => [
      name,
      {
        name,
        replaces: s.replaces,
        by: s.by ?? null,
        fidelity: s.fidelity ?? 'fake',
        services: s.services ?? null,
        env: strings(s.env),
        real: s.real ? { env: strings(s.real.env) } : null,
      },
    ]),
  );
  const signIn =
    raw.signIn === undefined
      ? null
      : typeof raw.signIn === 'string'
        ? { command: raw.signIn, service: null, cwd: null }
        : { command: raw.signIn.command, service: raw.signIn.service ?? null, cwd: raw.signIn.cwd ?? null };
  const firstService =
    Object.values(services).find((s) => s.url !== null)?.name ?? Object.keys(services)[0] ?? null;
  if (raw.inbox !== undefined) {
    if (INBOX in services)
      refuse(
        file,
        read.lineOf(['services', INBOX]),
        "Rehearse's own inbox is the service “inbox”, so yours can't have its name: rename it, or leave inbox out.",
      );
    services[INBOX] = inboxService();
  }
  const m: Manifest = {
    file,
    dir,
    raw,
    base: raw.base ?? 'main',
    checkout: raw.checkout ? path.resolve(dir, raw.checkout) : null,
    prepare: raw.prepare ?? null,
    seed: raw.seed ?? true,
    overlay: (raw.overlay ?? []).map((o) => ({ from: path.resolve(dir, o.from), to: o.to })),
    services,
    signIn,
    people,
    worlds,
    standins,
    scenarios: scenariosOf(raw.scenarios),
    defaults: {
      service: raw.defaults?.service ?? ('api' in services ? 'api' : firstService),
      world: raw.defaults?.world ?? Object.values(worlds).find((w) => w.default)?.name ?? null,
      person: raw.defaults?.person ?? Object.values(people).find((p) => p.default)?.name ?? null,
    },
    setAside: {
      keys: raw.setAside?.keys ?? [],
      values: raw.setAside?.values ?? [],
      keep: raw.setAside?.keep ?? [],
    },
    affected: { graph: raw.affected?.graph ?? null, inert: raw.affected?.inert ?? [...INERT_BY_DEFAULT] },
    budget: { services: raw.budget?.services ?? 1, checkouts: raw.budget?.checkouts ?? 3 },
    keys: Object.fromEntries(Object.entries(raw.keys ?? {}).map(([n, k]) => [n, keyOf(n, k)])),
    repositories: Object.fromEntries(
      Object.entries(raw.repositories ?? {}).map(([n, r]) => [n, repositoryOf(dir, n, r)]),
    ),
    inbox: raw.inbox !== undefined,
    lineOf: (at, key) => read.lineOf(at, key),
  };
  checkWhatTheSchemaCant(m);
  return m;
}

export function loadManifest(file: string): Manifest {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    throw new RehearseError('no_manifest', `Rehearse can't read ${file}: ${(error as Error).message}`);
  }
  return manifestFrom(text, file);
}

export function hashOf(value: unknown): string {
  const withKeysSorted = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(withKeysSorted)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.keys(v as object)
              .sort()
              .map((k) => [k, withKeysSorted((v as Record<string, unknown>)[k])]),
          )
        : v;
  return createHash('sha256')
    .update(JSON.stringify(withKeysSorted(value) ?? null))
    .digest('hex')
    .slice(0, 16);
}
