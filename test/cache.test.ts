import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cached, cacheKeyOf, groupsOf, keep, type KeyParts, type Observation } from '../src/run/index.ts';
import { runnerOf } from '../src/kinds/index.ts';
import { manifestFrom, type Manifest } from '../src/manifest/index.ts';
import type { Scenario } from '../src/scenarios/index.ts';
import { scratch } from './helpers.ts';

const observation = (over: Partial<Observation>): Observation => ({
  v: 1,
  ok: true,
  scenario: {
    id: 'a.hurl#A',
    kind: 'call',
    name: 'A',
    file: 'a.hurl',
    area: 'x',
    from: 'checkout',
    definition: 'd',
  },
  checkout: { path: '/c', ref: null, commit: 'c0ffee0000000000000000000000000000000000', dirty: false },
  world: null,
  person: null,
  standins: [],
  failures: [],
  broke: null,
  observed: { kind: 'call' },
  artifacts: [],
  ms: 1,
  at: '2026-12-03T00:00:00Z',
  rehearse: '0.2.0',
  runner: 'call/1',
  cacheKey: 'k1',
  cached: false,
  ...over,
});

describe('the baseline cache', () => {
  const m = () => manifestFrom('', path.join(scratch(), 'rehearse.yaml'));

  it('keeps an observation of a clean commit, and gives it back marked cached', () => {
    const man = m();
    expect(keep(man, observation({}))).toBe(true);
    expect(cached(man, 'c0ffee0000000000000000000000000000000000', 'k1')).toMatchObject({
      cached: true,
      scenario: { id: 'a.hurl#A' },
    });
  });

  it('never keeps a dirty checkout, a broken run, or a call that didn’t answer', () => {
    const man = m();
    expect(
      keep(man, observation({ checkout: { path: '/c', ref: null, commit: 'c0ffee', dirty: true } })),
    ).toBe(false);
    expect(keep(man, observation({ broke: { step: 'up', says: 'no' }, observed: null }))).toBe(false);
    expect(
      keep(
        man,
        observation({
          ok: false,
          failures: [{ text: 'GET /', expected: null, got: 'It didn’t answer: fetch failed' }],
        }),
      ),
    ).toBe(false);
    expect(keep(man, observation({ cacheKey: null }))).toBe(false);
  });

  it('keeps a scenario that fails its own asserts: that is what the base does', () => {
    expect(
      keep(m(), observation({ ok: false, failures: [{ text: 'HTTP 200', expected: '200', got: '404' }] })),
    ).toBe(true);
  });
});

describe('the cache key', () => {
  const base = () => {
    const dir = scratch({
      'overlay/serve.ts': 'one',
      'rehearse.yaml':
        'services:\n  api: { up: x }\nscenarios:\n  calls:\n    paths: ["*.hurl"]\n    variables: { client: "1.0" }\noverlay:\n  - { from: overlay/serve.ts, to: apps/api/serve.ts }\n',
    });
    return {
      dir,
      m: manifestFrom(readFileSync(path.join(dir, 'rehearse.yaml'), 'utf8'), path.join(dir, 'rehearse.yaml')),
    };
  };
  const scenario = (over: Partial<Scenario> = {}): Scenario => ({
    id: 'a.hurl#A',
    kind: 'call',
    name: 'A',
    file: 'a.hurl',
    abs: '/a.hurl',
    line: 2,
    from: 'checkout',
    area: 'x',
    definition: 'd1',
    context: 'c1',
    world: null,
    person: null,
    service: 'api',
    covers: [],
    spec: null,
    ...over,
  });
  const key = async (m: Manifest, s: Scenario, over: Partial<KeyParts> = {}) =>
    cacheKeyOf({
      commit: 'c0ffee',
      scenario: s,
      world: null,
      person: null,
      real: [],
      runner: await runnerOf('call'),
      manifest: m,
      ...over,
    });

  it('changes with each part a scenario’s result depends on', async () => {
    const { dir, m } = base();
    const k = await key(m, scenario());
    expect(await key(m, scenario())).toBe(k);
    expect(await key(m, scenario({ definition: 'd2' }))).not.toBe(k);
    expect(await key(m, scenario({ context: 'c2' }))).not.toBe(k);
    expect(await key(m, scenario(), { commit: 'beef' })).not.toBe(k);
    expect(await key(m, scenario(), { world: 'w' })).not.toBe(k);
    expect(await key(m, scenario(), { person: 'owner' })).not.toBe(k);
    expect(await key(m, scenario(), { real: ['ai'] })).not.toBe(k);
    const vars = manifestFrom(
      readFileSync(path.join(dir, 'rehearse.yaml'), 'utf8').replace('1.0', '2.0'),
      path.join(dir, 'rehearse.yaml'),
    );
    expect(await key(vars, scenario())).not.toBe(k);
    writeFileSync(path.join(dir, 'overlay/serve.ts'), 'two');
    expect(await key(m, scenario())).not.toBe(k);
  });

  it('doesn’t change with a part the scenario doesn’t use', async () => {
    const { dir, m } = base();
    const k = await key(m, scenario());
    const more = manifestFrom(
      `${readFileSync(path.join(dir, 'rehearse.yaml'), 'utf8')}worlds:\n  other: {}\n`,
      path.join(dir, 'rehearse.yaml'),
    );
    expect(await key(more, scenario())).toBe(k);
  });

  it('holds the group it runs with, since its answer can depend on every scenario that runs with it', async () => {
    const { m } = base();
    const k = await key(m, scenario());
    expect(await key(m, scenario(), { group: 'g1' })).not.toBe(k);
    expect(await key(m, scenario(), { group: 'g2' })).not.toBe(await key(m, scenario(), { group: 'g1' }));
  });

  it('groups scenarios on the same services in the same world, in the order they run, and leaves one that needs none alone', async () => {
    const { m } = base();
    const a = scenario({ id: 'a.hurl#A' });
    const b = scenario({ id: 'a.hurl#B', definition: 'd2' });
    const alone = scenario({ id: 'a.hurl#C', service: null });
    const groups = await groupsOf(m, [a, b, alone], null);
    expect(groups.get(a.id)).toBe(groups.get(b.id));
    expect(groups.has(alone.id)).toBe(false);
    expect((await groupsOf(m, [b, a], null)).get(a.id)).not.toBe(groups.get(a.id));
    const elsewhere = scenario({ id: 'a.hurl#B', definition: 'd2', world: 'other' });
    const apart = await groupsOf(m, [a, elsewhere], null);
    expect(apart.get(a.id)).not.toBe(apart.get(elsewhere.id));
  });
});
