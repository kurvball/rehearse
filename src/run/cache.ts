import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { KindRunner } from '../kinds/index.ts';
import { hashOf, withWhatTheyName, type Manifest } from '../manifest/index.ts';
import type { Scenario } from '../scenarios/index.ts';
import { stateDir } from '../services/index.ts';
import { chainOf } from '../worlds/index.ts';
import { dirtyAnywhere, type Observation } from './observation.ts';

export function hashOfContents(at: string): string {
  const hash = createHash('sha256');
  const walk = (p: string, rel: string): void => {
    if (!existsSync(p)) {
      hash.update(`missing ${rel}\n`);
      return;
    }
    if (statSync(p).isDirectory())
      for (const name of readdirSync(p).sort()) walk(path.join(p, name), `${rel}/${name}`);
    else hash.update(`${rel}\n`).update(readFileSync(p));
  };
  walk(at, '.');
  return hash.digest('hex').slice(0, 16);
}

const settingsWithoutPaths = (block: { paths: unknown }): unknown => {
  const { paths: _paths, ...rest } = block;
  return rest;
};

export function manifestPartsUsedBy(
  m: Manifest,
  services: readonly string[],
  world: string | null,
  kind: string,
): unknown {
  const kinds: Record<string, unknown> = {
    call: settingsWithoutPaths(m.scenarios.calls),
    piece: settingsWithoutPaths(m.scenarios.pieces),
    flow: settingsWithoutPaths(m.scenarios.flows),
  };
  return {
    services: services.map((s) => m.services[s] ?? null),
    world: world && m.worlds[world] ? chainOf(m, world) : null,
    standins: Object.values(m.standins).filter(
      (x) => x.services === null || x.services.some((s) => services.includes(s)),
    ),
    prepare: m.prepare,
    signIn: m.signIn,
    kind: kinds[kind] ?? null,
    overlay: m.overlay.map((o) => [o.to, hashOfContents(o.from)]),
  };
}

export async function groupsOf(
  m: Manifest,
  scenarios: readonly Scenario[],
  world: string | null,
): Promise<Map<string, string>> {
  const { runnerOf } = await import('../kinds/index.ts');
  const groups = new Map<string, Scenario[]>();
  for (const s of scenarios) {
    const services = (await runnerOf(s.kind)).services(s, m);
    if (services.length === 0) continue;
    const sameServicesInTheSameWorld = `${world ?? s.world ?? ''}|${[...services].sort().join(',')}`;
    groups.set(sameServicesInTheSameWorld, [...(groups.get(sameServicesInTheSameWorld) ?? []), s]);
  }
  const out = new Map<string, string>();
  for (const members of groups.values()) {
    const hash = hashOf(members.map((s) => [s.id, s.definition, s.context ?? null]));
    for (const s of members) out.set(s.id, hash);
  }
  return out;
}

export interface KeyParts {
  group?: string | null;
  commit: string;
  copies?: Readonly<Record<string, string>> | undefined;
  scenario: Scenario;
  world: string | null;
  person: string | null;
  real: readonly string[];
  runner: KindRunner;
  manifest: Manifest;
}

export function cacheKeyOf(p: KeyParts): string {
  const own = p.runner.services(p.scenario, p.manifest);
  const services = [...own, ...withWhatTheyName(p.manifest, own).filter((name) => !own.includes(name))];
  return hashOf({
    commit: p.commit,
    ...(p.copies && { copies: p.copies }),
    id: p.scenario.id,
    definition: p.scenario.definition,
    context: p.scenario.context ?? null,
    group: p.group ?? null,
    world: p.world,
    person: p.person,
    real: [...p.real].sort(),
    runner: p.runner.version,
    manifest: manifestPartsUsedBy(p.manifest, services, p.world, p.scenario.kind),
  });
}

const fileOf = (m: Manifest, commit: string, key: string) =>
  path.join(stateDir(m.dir), 'cache', commit.slice(0, 12), `${key}.json`);

export function cached(m: Manifest, commit: string, key: string): Observation | null {
  const file = fileOf(m, commit, key);
  if (!existsSync(file)) return null;
  try {
    return { ...(JSON.parse(readFileSync(file, 'utf8')) as Observation), cached: true };
  } catch {
    return null;
  }
}

const didntAnswer = (o: Observation): boolean =>
  o.failures.some((f) => typeof f.got === 'string' && /^It didn’t answer|timed out/.test(f.got));

export function keep(m: Manifest, o: Observation): boolean {
  if (!o.cacheKey || !o.checkout.commit || dirtyAnywhere(o.checkout) || o.broke) return false;
  if (didntAnswer(o)) return false;
  const file = fileOf(m, o.checkout.commit, o.cacheKey);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(o)}\n`);
  return true;
}
