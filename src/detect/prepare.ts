import path from 'node:path';
import type { Finding } from './finding.ts';
import { dependenciesOf, isFile, joined, packageAt, type Package, type Repository } from './repository.ts';
import { quoted } from './scripts.ts';
import type { Service } from './services.ts';

export interface Build {
  pkg: Package;
  why: string;
}

export interface Prepare {
  command: string | null;
  from: string[];
  findings: Finding[];
}

function entryOf(json: Package['json']): string | null {
  const pick = (value: unknown): string | null => {
    if (typeof value === 'string') return value;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const v = value as Record<string, unknown>;
    return pick(v['.'] ?? v.import ?? v.default ?? v.require ?? v.node);
  };
  return (
    pick(json.exports) ??
    (typeof json.module === 'string' ? json.module : null) ??
    (typeof json.main === 'string' ? json.main : null)
  );
}

export function buildsOf(
  repo: Repository,
  services: readonly Service[],
  pieceDirs: readonly string[],
): Build[] {
  const byName = new Map(repo.packages.filter((p) => p.name).map((p) => [p.name!, p]));
  const users = [
    ...services.map((s) => ({ pkg: s.pkg, by: s.name })),
    ...pieceDirs.flatMap((dir) => {
      const pkg = packageAt(repo.root, dir);
      return pkg ? [{ pkg, by: `the pieces in ${dir || 'the root package'}` }] : [];
    }),
  ];
  const walked = new Set(users.map((u) => u.pkg.dir));
  const checked = new Set<string>();
  const used: Build[] = [];
  for (let i = 0; i < users.length; i += 1) {
    const { pkg, by } = users[i]!;
    for (const name of dependenciesOf(pkg.json)) {
      const dep = byName.get(name);
      if (!dep || dep.dir === pkg.dir || checked.has(dep.dir)) continue;
      checked.add(dep.dir);
      if (!walked.has(dep.dir)) users.push({ pkg: dep, by });
      walked.add(dep.dir);
      const entry = entryOf(dep.json);
      const file = entry ? joined(dep.dir, entry) : null;
      if (file && dep.scripts.build && (!isFile(path.join(repo.root, file)) || repo.ignored(file)))
        used.push({ pkg: dep, why: `${by} uses ${name}, whose ${entry} its build writes` });
    }
  }
  const own = services
    .filter((s) => s.built !== null && s.pkg.scripts.build)
    .map((s) => ({ pkg: s.pkg, why: `${s.name} runs ${s.built}, which its build writes` }));
  return [...used.toReversed(), ...own];
}

const inside = (dir: string, command: string): string =>
  dir ? `(cd ${quoted(dir)} && ${command})` : command;

export function prepareOf(repo: Repository, builds: readonly Build[]): Prepare {
  const steps: string[] = [];
  const findings: Finding[] = [];
  for (const lock of repo.lockfiles) {
    steps.push(inside(joined(repo.prefix, lock.dir), lock.install));
    findings.push({ kind: 'prepare', from: lock.file, written: true, why: lock.install });
  }
  findings.push(...repo.locking);
  const installs = repo.lockfiles.length > 0 || repo.locking.length === 0;
  for (const build of builds) {
    const run = `${repo.managerOf(build.pkg.dir)} run build`;
    if (installs) steps.push(inside(joined(repo.prefix, build.pkg.dir), run));
    findings.push({
      kind: 'build',
      from: build.pkg.file,
      written: installs,
      why: installs
        ? `${run}: ${build.why}`
        : `${build.why}, but it waits for an install prepare can't write.`,
    });
  }
  return {
    command: steps.length ? steps.join(' && ') : null,
    from: findings.filter((f) => f.written).map((f) => f.from),
    findings,
  };
}
