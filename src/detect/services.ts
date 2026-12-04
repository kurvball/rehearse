import path from 'node:path';
import type { Finding } from './finding.ts';
import {
  isFile,
  joined,
  readText,
  within,
  type Manager,
  type Package,
  type Repository,
} from './repository.ts';
import { FILE_LIKE, quoted, readScript, type Framework, type Read } from './scripts.ts';

export interface Service {
  name: string;
  pkg: Package;
  server: Framework | 'node';
  up: string;
  env: Record<string, string>;
  ready: string;
  built: string | null;
}

type Seen = { service: Omit<Service, 'name'>; what: string } | { why: string; next?: string };

const SCRIPTS = ['dev', 'start', 'serve', 'develop'];

const RUN: Readonly<Record<Manager, (script: string, args: string) => string>> = {
  pnpm: (s, a) => `pnpm run ${quoted(s)}${a ? ` ${a}` : ''}`,
  npm: (s, a) => `npm run ${quoted(s)}${a ? ` -- ${a}` : ''}`,
  yarn: (s, a) => `yarn run ${quoted(s)}${a ? ` ${a}` : ''}`,
  bun: (s, a) => `bun run ${quoted(s)}${a ? ` ${a}` : ''}`,
};

const NAMES: Readonly<Record<Framework, string>> = { vite: 'Vite', next: 'Next', astro: 'Astro' };

const READS_PORT =
  /process\.env\.PORT\b|process\.env\[\s*['"`]PORT['"`]\s*\]|\{[^}]*\bPORT\b[^}]*\}\s*=\s*process\.env\b|(?:Bun|import\.meta)\.env\.PORT\b|Deno\.env\.get\(\s*['"`]PORT['"`]/;
const HEALTH = /['"`](\/(?:api\/)?(?:healthz?|livez|readyz|ping))['"`]/;
const RELATIVE_IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g;
const EXTENSIONS = ['', '.js', '.mjs', '.cjs', '.ts', '.mts', '.cts', '/index.js', '/index.mjs', '/index.ts'];
const SOURCES_READ = 200;

const BY_HAND = 'Write its service by hand: an up command with {{port}} where the port goes, and port: auto.';

function resolveFile(repo: Repository, from: string, spec: string): string | null {
  const base = joined(from, spec);
  const tried = [...EXTENSIONS.map((e) => base + e), base.replace(/\.([cm]?)js$/, '.$1ts')];
  return tried.find((f) => !f.startsWith('..') && isFile(path.join(repo.root, f))) ?? null;
}

interface Source {
  file: string;
  text: string;
}

function sourcesFrom(repo: Repository, entry: string): Source[] {
  const text = readText(path.join(repo.root, entry));
  if (text === null) return [];
  const out: Source[] = [{ file: entry, text }];
  for (const m of text.matchAll(RELATIVE_IMPORT)) {
    if (out.length > 20) break;
    const file = resolveFile(repo, path.posix.dirname(entry), m[1]!);
    const more = file && !out.some((o) => o.file === file) ? readText(path.join(repo.root, file)) : null;
    if (file && more !== null) out.push({ file, text: more });
  }
  return out;
}

function sourcesIn(repo: Repository, dir: string): Source[] {
  return repo.files
    .filter((f) => within(joined(dir, 'src'), f) && FILE_LIKE.test(f))
    .slice(0, SOURCES_READ)
    .flatMap((file) => {
      const text = readText(path.join(repo.root, file));
      return text === null ? [] : [{ file, text }];
    });
}

function nodeServer(repo: Repository, pkg: Package, read: Extract<Read, { as: 'node' }>): Seen {
  const its = `its ${read.script} script`;
  if (!read.entry)
    return { why: `${its} runs ${read.tool} without a file Rehearse can read.`, next: BY_HAND };
  const entry = resolveFile(repo, pkg.dir, read.entry);
  const built = entry === null || repo.ignored(entry);
  const canBuild = pkg.scripts.build !== undefined;
  const sources = built ? (canBuild ? sourcesIn(repo, pkg.dir) : []) : sourcesFrom(repo, entry);
  const reading = sources.find((s) => READS_PORT.test(s.text));
  if (!reading)
    return {
      why: built
        ? `${its} runs ${read.entry}, which is built, and ${canBuild ? 'no file in src/ reads PORT' : 'there is no build script'}, so Rehearse can't give it a free port.`
        : `${its} runs ${read.entry}, which doesn't read PORT, so Rehearse can't give it a free port.`,
      next: 'Make it listen on process.env.PORT, or write its service by hand with {{port}} where the port goes.',
    };
  const health = [reading, ...sources].map((s) => HEALTH.exec(s.text)?.[1]).find(Boolean) ?? '/';
  const manager = repo.managerOf(pkg.dir);
  return {
    service: {
      pkg,
      server: 'node',
      up: RUN[manager](read.script, ''),
      env: { PORT: '{{port}}' },
      ready: `http://127.0.0.1:{{port}}${health}`,
      built: built ? joined(pkg.dir, read.entry) : null,
    },
    what: `a Node server that reads PORT${built ? ', built first' : ''}, on a free port`,
  };
}

function frameworkServer(repo: Repository, pkg: Package, read: Extract<Read, { as: 'framework' }>): Seen {
  const { framework, script, words } = read;
  const manager = repo.managerOf(pkg.dir);
  const more = [
    ...(framework === 'vite' && !words.includes('--strictPort') ? ['--strictPort'] : []),
    ...(framework !== 'next' && !words.some((w) => w === '--host' || w.startsWith('--host='))
      ? ['--host', '127.0.0.1']
      : []),
  ];
  const up = RUN[manager](script, [framework === 'next' ? '-p' : '--port', '{{port}}', ...more].join(' '));
  return {
    service: { pkg, server: framework, up, env: {}, ready: 'http://127.0.0.1:{{port}}/', built: null },
    what: `${NAMES[framework]}'s dev server, on a free port`,
  };
}

function left(read: Exclude<Read, { as: 'framework' | 'node' | 'tool' }>): Seen {
  const its = `its ${read.script} script`;
  switch (read.as) {
    case 'others':
      return {
        why: `${its} runs ${read.tool}, which starts other packages' scripts; Rehearse brings each app up as a service of its own.`,
      };
    case 'unknown':
      return {
        why: `${its} runs ${read.tool}, and Rehearse can't tell how that takes a port.`,
        next: BY_HAND,
      };
    case 'fixed':
      return {
        why: `${its} fixes its port (${read.port}), so Rehearse can't give it a free one without running something else.`,
        next: 'Take the port out of the script, since Rehearse gives it one, or write its service by hand.',
      };
    case 'together':
      return {
        why:
          read.how === '&'
            ? `${its} runs commands side by side (&), and a service is one server Rehearse gives one port.`
            : `${its} pipes the server's output into another command (|), so the port Rehearse adds wouldn't reach the server.`,
        next: BY_HAND,
      };
    case 'handover':
      return {
        why: `${its} hands over to ${read.via}, which doesn't pass on the port Rehearse adds.`,
        next: `End that call with --, as in ${read.via} --, or write its service by hand.`,
      };
  }
}

function seen(repo: Repository, pkg: Package): Seen | null {
  for (const script of SCRIPTS.filter((s) => s in pkg.scripts)) {
    const read = readScript(pkg.scripts, script);
    if (read.as === 'framework') return frameworkServer(repo, pkg, read);
    if (read.as === 'node') return nodeServer(repo, pkg, read);
    if (read.as !== 'tool') return left(read);
  }
  return null;
}

const safe = (word: string | null): string =>
  (word ?? '')
    .replace(/^@[^/]+\//, '')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^[^A-Za-z_]+|-+$/g, '');

function nameOf(pkg: Package, server: Service['server'], taken: ReadonlySet<string>): string {
  const byKind = server === 'node' ? 'api' : 'web';
  const tried = (pkg.dir ? [safe(path.posix.basename(pkg.dir)), safe(pkg.name), byKind] : [byKind]).filter(
    Boolean,
  );
  const free = tried.find((name) => !taken.has(name));
  if (free) return free;
  for (let n = 2; ; n += 1) if (!taken.has(`${tried[0]}-${n}`)) return `${tried[0]}-${n}`;
}

export function servicesOf(repo: Repository): { services: Service[]; findings: Finding[] } {
  const services: Service[] = [];
  const findings: Finding[] = [];
  for (const pkg of repo.packages) {
    const found = seen(repo, pkg);
    if (!found) continue;
    if ('service' in found) {
      const name = nameOf(pkg, found.service.server, new Set(services.map((s) => s.name)));
      services.push({ name, ...found.service });
      findings.push({ kind: 'service', name, from: pkg.file, written: true, why: found.what });
    } else
      findings.push({
        kind: 'service',
        from: pkg.file,
        written: false,
        why: found.why,
        ...(found.next !== undefined && { next: found.next }),
      });
  }
  return { services, findings };
}
