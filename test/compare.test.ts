import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Comparison } from '../src/compare/index.ts';
import { cli, gitIn, meets, scratch, shop } from './helpers.ts';

const verdicts = (c: Comparison) => Object.fromEntries(c.scenarios.map((s) => [s.scenario.id, s.verdict]));
const CALLS = 'packages/api/items.hurl';

describe('an announcement that names nothing', () => {
  it('is said, not dropped, in a whole comparison', async () => {
    const dir = shop();
    const c = (await cli(dir, 'compare', '--base', 'main', '--said', 'packages/api/nope.hurl#Typo', '--json'))
      .json as Comparison;
    meets('comparison', c);
    expect(c.refused).toContainEqual({
      side: 'head',
      file: '--said',
      says: 'The announcement names packages/api/nope.hurl#Typo, which matches no scenario compared.',
    });
  });
});

describe('announcements from changesets', () => {
  it('reads the rehearse: lines of the changesets the change adds, with each one’s why', async () => {
    const dir = shop();
    mkdirSync(path.join(dir, '.changeset'), { recursive: true });
    writeFileSync(
      path.join(dir, '.changeset', 'two-decimal-prices.md'),
      [
        '---',
        "'shop': minor",
        '---',
        '',
        'Prices are sent with two decimals.',
        '',
        '```announce',
        `rehearse: ${CALLS}#The owner sees every item`,
        'rehearse: packages/report/*.rehearse.yaml — The report writes prices with two decimals.',
        'rehearse: packages/api/nope.hurl#Typo',
        'cast: pricing-assistant',
        '```',
        '',
      ].join('\n'),
    );
    const c = (await cli(dir, 'compare', '--base', 'main', '--announce-from', 'changesets', '--json'))
      .json as Comparison;
    meets('comparison', c);
    const byId = (id: string) => c.scenarios.find((s) => s.scenario.id === id)!;
    expect(byId(`${CALLS}#The owner sees every item`)).toMatchObject({
      verdict: 'said',
      said: 'announced',
      why: 'Prices are sent with two decimals.',
    });
    expect(byId('packages/report/weekly.rehearse.yaml')).toMatchObject({
      verdict: 'said',
      why: 'The report writes prices with two decimals.',
    });
    expect(c.refused).toContainEqual({
      side: 'head',
      file: '.changeset/two-decimal-prices.md',
      says: 'The announcement names packages/api/nope.hurl#Typo, which matches no scenario compared.',
    });
  });

  it('refuses a source it does not know', async () => {
    const out = await cli(shop(), 'compare', '--announce-from', 'commits', '--json');
    expect(out.code).toBe(2);
    expect(out.json).toMatchObject({ ok: false, error: { code: 'usage' } });
  });
});

describe('rehearse compare, on the shop', () => {
  it('sorts each scenario into its verdict, and reads the base from the cache the second time', async () => {
    const dir = shop();
    writeFileSync(
      path.join(dir, 'announce.yaml'),
      `changes:\n  - scenario: "${CALLS}#A member isn't told the admin page exists"\n    why: A member is now refused with 403.\n`,
    );
    const first = await cli(dir, 'compare', '--base', 'main', '--announce', 'announce.yaml', '--json');
    meets('comparison', first.json);
    const c = first.json as Comparison;
    expect(first.code).toBe(1);
    expect(verdicts(c)).toEqual({
      [`${CALLS}#The shop says it is up`]: 'same',
      [`${CALLS}#The shop names itself`]: 'said',
      [`${CALLS}#The owner sees every item`]: 'unsaid',
      [`${CALLS}#A member isn't told the admin page exists`]: 'said',
      [`${CALLS}#The count is right`]: 'fails',
      [`${CALLS}#The owner finds items by name`]: 'new',
      [`${CALLS}#Nobody is let in without a token`]: 'same',
      'packages/report/weekly.rehearse.yaml': 'unsaid',
    });
    expect(c.line).toBe(
      '2 as on the base · 1 new · 2 changed and said so (1 announced, 1 edited) · 2 changed without saying so · 1 fails on the head · 1 gone',
    );
    const byId = (id: string) => c.scenarios.find((s) => s.scenario.id === id)!;
    expect(byId(`${CALLS}#A member isn't told the admin page exists`)).toMatchObject({
      said: 'announced',
      edited: true,
      why: 'A member is now refused with 403.',
    });
    expect(byId(`${CALLS}#The owner sees every item`).differences).toEqual([
      { path: '$.items[*].price', base: '3.5', head: '"3.50"', count: 3 },
    ]);
    expect(byId('packages/report/weekly.rehearse.yaml').differences).toEqual([
      { path: 'weekly.csv column 3 "price"', base: '"3.5"', head: '"3.50"', count: 2 },
    ]);
    expect(byId(`${CALLS}#The owner sees every item`).setAside).toMatchObject({ ids: 3, times: 3 });
    expect(c.gone.map((g) => g.name)).toEqual(['The legacy ping answers']);
    expect(c.byChange.map((b) => b.path)).toEqual(['$.items[*].price', 'weekly.csv column 3 "price"']);
    expect(c.standins).toEqual([
      {
        name: 'payments',
        replaces: 'The payment provider',
        by: 'packages/api/server.mjs (its fake provider)',
        fidelity: 'fake',
        real: false,
      },
    ]);
    expect(c.base.cached).toBe(0);

    const second = (await cli(dir, 'compare', '--base', 'main', '--json')).json as Comparison;
    expect(second.base.cached).toBe(7);
    expect(verdicts(second)[`${CALLS}#A member isn't told the admin page exists`]).toBe('said');
    expect(second.scenarios.find((s) => s.scenario.id.endsWith('admin page exists'))!.said).toBe('edited');
  });

  it('says once when the base doesn’t come up, and gives no verdicts', async () => {
    const dir = shop();
    const manifest = path.join(dir, 'rehearse.yaml');
    writeFileSync(
      manifest,
      readFileSync(manifest, 'utf8').replace(
        'node packages/api/server.mjs',
        'node packages/api/server-v2.mjs',
      ),
    );
    writeFileSync(
      path.join(dir, 'packages/api/server-v2.mjs'),
      readFileSync(path.join(dir, 'packages/api/server.mjs')),
    );
    gitIn(dir, 'add', '-A');
    gitIn(dir, 'commit', '-qm', 'Rename the server');
    const out = (await cli(dir, 'compare', '--base', 'main', '--json')).json as Comparison;
    meets('comparison', out);
    expect(out.base).toMatchObject({ ok: false, step: 'up' });
    expect(out.base.says).toMatch(/stopped before it was ready/);
    expect(out.scenarios).toEqual([]);
    expect(out.line).toMatch(/^The base didn't come up/);
  });

  it('compares only what a change reaches with --affected', async () => {
    const dir = shop();
    gitIn(dir, 'checkout', '-q', 'main');
    gitIn(dir, 'checkout', '-qb', 'report-only');
    const report = path.join(dir, 'packages/report/report.mjs');
    writeFileSync(
      report,
      readFileSync(report, 'utf8').replace('String(s.quantity)', 'String(s.quantity * 2)'),
    );
    const out = (await cli(dir, 'compare', '--base', 'main', '--affected', '--json')).json as Comparison;
    expect(out.scenarios.map((s) => [s.scenario.id, s.verdict])).toEqual([
      ['packages/report/weekly.rehearse.yaml', 'unsaid'],
    ]);
    expect(out.scenarios[0]!.differences[0]!.path).toBe('weekly.csv column 4 "quantity"');
  });
});

describe('rehearse run and list, on the shop', () => {
  it('runs one scenario on a ref and prints its observation', async () => {
    const dir = shop();
    const out = await cli(dir, 'run', `${CALLS}#The count is right`, '--on', 'main', '--json');
    meets('observation', out.json);
    expect(out.json).toMatchObject({
      ok: true,
      world: 'stocked',
      person: 'owner',
      observed: { status: 200, body: { count: 3 } },
    });
    const failing = await cli(dir, 'run', `${CALLS}#The count is right`, '--json');
    expect(failing.code).toBe(1);
    expect(failing.json).toMatchObject({ ok: false, failures: [{ line: 30, expected: '3', got: '2' }] });
  });

  it('never keeps a token in what it observed', async () => {
    const dir = shop();
    const out = await cli(dir, 'run', `${CALLS}#The owner sees every item`, '--json');
    expect(JSON.stringify(out.json)).not.toContain('local-owner-0001');
  });

  it('lists what a change reaches through the packages that depend on it', async () => {
    const dir = shop();
    const out = await cli(dir, 'list', '--affected', 'packages/api/server.mjs', '--json');
    meets('list', out.json);
    const scenarios = (out.json as { scenarios: { id: string; reachedBy: string[] }[] }).scenarios;
    expect(scenarios.find((s) => s.id.endsWith('weekly.rehearse.yaml'))!.reachedBy).toEqual([
      'it is in @shop/report, which depends on @shop/api',
    ]);
    const report = await cli(dir, 'list', '--affected', 'packages/report/report.mjs', '--json');
    expect((report.json as { scenarios: { id: string }[] }).scenarios.map((s) => s.id)).toEqual([
      'packages/report/weekly.rehearse.yaml',
    ]);
    const root = await cli(dir, 'list', '--affected', 'pnpm-workspace.yaml', '--json');
    expect((root.json as { scenarios: unknown[] }).scenarios).toHaveLength(8);
  });

  it('uses an import graph when the manifest names one, and falls back when it fails', async () => {
    const dir = shop();
    writeFileSync(
      path.join(dir, 'graph.mjs'),
      `const files = process.argv.slice(2).filter((a) => a !== '--json');\nprocess.stdout.write(JSON.stringify({ v: 1, dependents: Object.fromEntries(files.map((f) => [f, f.endsWith('stock.json') ? ['packages/report/weekly.rehearse.yaml'] : []])) }));\n`,
    );
    const manifest = path.join(dir, 'rehearse.yaml');
    writeFileSync(manifest, `${readFileSync(manifest, 'utf8')}affected: { graph: node graph.mjs }\n`);
    const out = (await cli(dir, 'list', '--affected', 'packages/report/stock.json', '--json')).json as {
      by: string;
      graph: string;
      scenarios: { reachedBy: string[] }[];
    };
    expect(out.by).toBe('graph');
    expect(out.scenarios[0]!.reachedBy).toContain(
      'it depends on packages/report/stock.json, directly or not',
    );
    writeFileSync(path.join(dir, 'graph.mjs'), 'process.exit(4);\n');
    const fell = (await cli(dir, 'list', '--affected', 'packages/report/stock.json', '--json')).json as {
      by: string;
      said: string;
    };
    expect(fell.by).toBe('packages');
    expect(fell.said).toMatch(/failed \(exit 4\)/);
  });
});

describe('rehearse up and down, on the shop', () => {
  it('bring the services up with the world built, and take them down', async () => {
    const dir = shop();
    const up = await cli(dir, 'up', '--json');
    meets('up', up.json);
    const url = (up.json as { services: { url: string }[] }).services[0]!.url;
    const items = (await (
      await fetch(`${url}/items`, { headers: { authorization: 'Bearer local-owner-0001' } })
    ).json()) as { items: unknown[] };
    expect(items.items).toHaveLength(3);
    const people = await cli(dir, 'people', '--json');
    expect(people.json).toMatchObject({ signedIn: true, variables: { shop: 'main-street' } });
    const down = await cli(dir, 'down', '--json');
    meets('up', down.json);
    await expect(fetch(`${url}/health`)).rejects.toThrow();
    meets('clean', (await cli(dir, 'clean', '--json')).json);
  });
});

describe('a repository that is one package, with an import graph', () => {
  it('lets the graph say what a file reaches, and only a file it doesn’t hold reaches every scenario', async () => {
    const dir = scratch({
      'package.json': '{"name": "one", "private": true}\n',
      'rehearse.yaml':
        "scenarios:\n  files: ['scenarios/*.rehearse.yaml']\naffected: { graph: node graph.mjs }\n",
      'scenarios/a.rehearse.yaml':
        "name: A\ncovers: ['src/a.ts']\nrun: echo a > {{output}}/a.txt\noutput: { file: a.txt, layout: lines }\n",
      'scenarios/b.rehearse.yaml':
        "name: B\ncovers: ['src/b.ts']\nrun: echo b > {{output}}/b.txt\noutput: { file: b.txt, layout: lines }\n",
      'graph.mjs': `process.stdout.write(JSON.stringify({ v: 1, dependents: { 'src/util.ts': ['src/a.ts'] }, unknown: ['package.json'] }));\n`,
    });
    gitIn(dir, 'init', '-q', '-b', 'main');
    const reached = async (file: string) =>
      (
        (await cli(dir, 'list', '--affected', file, '--json')).json as { scenarios: { id: string }[] }
      ).scenarios.map((s) => s.id);
    expect(await reached('src/util.ts')).toEqual(['scenarios/a.rehearse.yaml']);
    expect(await reached('package.json')).toEqual(['scenarios/a.rehearse.yaml', 'scenarios/b.rehearse.yaml']);
  });

  it('runs the checkout’s own Ashlar from the checkout, so the folder’s name never reaches the shell', async () => {
    const dir = path.join(scratch({}), 'shop $(touch injected) `touch injected`');
    const files = {
      'package.json': '{"name": "one", "private": true}\n',
      'ashlar.config.ts': 'export default {};\n',
      'rehearse.yaml': "scenarios:\n  files: ['scenarios/*.rehearse.yaml']\n",
      'scenarios/a.rehearse.yaml':
        "name: A\ncovers: ['src/a.ts']\nrun: echo a > {{output}}/a.txt\noutput: { file: a.txt, layout: lines }\n",
      'graph.mjs': `process.stdout.write(JSON.stringify({ v: 1, dependents: { 'src/util.ts': ['src/a.ts'] } }));\n`,
      'node_modules/.bin/ashlar': '#!/bin/sh\nexec node graph.mjs "$@"\n',
    };
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      writeFileSync(path.join(dir, file), text, { mode: 0o755 });
    }
    gitIn(dir, 'init', '-q', '-b', 'main');
    const listed = await cli(dir, 'list', '--affected', 'src/util.ts', '--json');
    expect(listed.json).toMatchObject({
      by: 'graph',
      graph: 'node_modules/.bin/ashlar dependents',
      scenarios: [{ id: 'scenarios/a.rehearse.yaml' }],
    });
    expect(existsSync(path.join(dir, 'injected'))).toBe(false);
  });
});

describe('what the phase 6 review found', () => {
  it('up builds a world as runs do: its commands get $REHEARSE_URL', async () => {
    const dir = shop();
    const manifest = path.join(dir, 'rehearse.yaml');
    writeFileSync(
      manifest,
      readFileSync(manifest, 'utf8').replace(
        'add: node seed.mjs {{api_url}}',
        `add: node -e "require('node:fs').writeFileSync('url.txt', process.env.REHEARSE_URL)"`,
      ),
    );
    const up = await cli(dir, 'up', '--world', 'stocked', '--json');
    try {
      const url = (up.json as { services: { url: string }[] }).services[0]!.url;
      expect(readFileSync(path.join(dir, 'url.txt'), 'utf8')).toBe(url);
    } finally {
      await cli(dir, 'down');
    }
  });

  it('a scenario that didn’t run names its runner’s real version', async () => {
    const dir = shop();
    const manifest = path.join(dir, 'rehearse.yaml');
    writeFileSync(
      manifest,
      readFileSync(manifest, 'utf8').replace(
        'up: node packages/api/server.mjs --port {{port}}',
        'up: node gone.mjs',
      ),
    );
    const o = (await cli(dir, 'run', `${CALLS}#The count is right`, '--json')).json as {
      runner: string;
      broke: unknown;
    };
    meets('observation', o);
    expect(o.broke).not.toBeNull();
    expect(o.runner).toBe('call/2');
  });
});

describe('what the phase 2 review found', () => {
  it('a folder named like the base ref never stands in for it', async () => {
    const dir = shop();
    mkdirSync(path.join(dir, 'main'));
    const c = (await cli(dir, 'compare', '--base', 'main', '--json')).json as Comparison;
    expect(c.counts).toMatchObject({ new: 1, fails: 1, gone: 1 });
    const same = await cli(dir, 'compare', '--base', '.', '--json');
    expect(same.code).toBe(2);
  });

  it('a later call runs after the calls before it, so its baseline doesn’t depend on how it was first run', async () => {
    const dir = shop();
    await cli(dir, 'run', `${CALLS}#The count is right`, '--on', 'main');
    const c = (await cli(dir, 'compare', '--base', 'main', '--json')).json as Comparison;
    expect(c.scenarios.find((s) => s.scenario.id === `${CALLS}#The count is right`)!.verdict).toBe('fails');
    const observed = (await cli(dir, 'run', `${CALLS}#The owner sees every item`, '--json')).json as {
      observed: { before?: number };
    };
    expect(observed.observed.before).toBe(2);
  });

  it('a sign-in that fails never puts a token in what Rehearse prints or keeps', async () => {
    const dir = shop();
    writeFileSync(
      path.join(dir, 'people.mjs'),
      `${readFileSync(path.join(dir, 'people.mjs'), 'utf8')}\nconsole.error('the vault is locked'); process.exit(1);\n`,
    );
    gitIn(dir, 'commit', '-qam', 'A sign-in that fails');
    const out = await cli(dir, 'compare', '--base', 'main', '--json');
    const printed = JSON.stringify(out.json);
    expect(printed).not.toContain('local-owner-0001');
    expect(printed).toContain('the vault is locked');
    expect(readFileSync(path.join(dir, '.rehearse/compare/latest.json'), 'utf8')).not.toContain(
      'local-owner-0001',
    );
  });

  it('a service left up with another world isn’t used, and says so', async () => {
    const dir = shop();
    await cli(dir, 'up', '--world', 'empty');
    try {
      const out = await cli(dir, 'run', `${CALLS}#The owner sees every item`, '--json');
      expect(out.json).toMatchObject({ ok: false, broke: { step: 'world' } });
      const there = await cli(dir, 'run', `${CALLS}#The owner sees every item`, '--world', 'empty', '--json');
      expect(there.json).toMatchObject({
        ok: false,
        cacheKey: null,
        failures: [{ expected: '3', got: '0' }],
      });
    } finally {
      await cli(dir, 'down');
    }
  });

  it('prints a comparison on stdout even when it exits 1', async () => {
    const out = await cli(shop(), 'compare', '--base', 'main');
    expect(out.code).toBe(1);
    expect(out.refused).toBeUndefined();
  });

  it('applies the covering rule to every file an import graph says the change reaches', async () => {
    const dir = shop();
    writeFileSync(
      path.join(dir, 'graph.mjs'),
      `process.stdout.write(JSON.stringify({ v: 1, dependents: { 'packages/api/server.mjs': ['packages/report/report.mjs'] } }));\n`,
    );
    const manifest = path.join(dir, 'rehearse.yaml');
    writeFileSync(manifest, `${readFileSync(manifest, 'utf8')}affected: { graph: node graph.mjs }\n`);
    const out = (await cli(dir, 'list', '--affected', 'packages/api/server.mjs', '--json')).json as {
      by: string;
      scenarios: { id: string; reachedBy: string[] }[];
    };
    expect(out.by).toBe('graph');
    expect(out.scenarios.find((s) => s.id.endsWith('weekly.rehearse.yaml'))!.reachedBy[0]).toMatch(
      /@shop\/report, which the change reaches/,
    );
  });
});

describe('what the second review found', () => {
  it('runs and caches scenarios that share a service as a group, so one run alone never misleads a comparison', async () => {
    const dir = shop();
    gitIn(dir, 'checkout', '-q', 'main');
    gitIn(dir, 'checkout', '-qb', 'writes');
    writeFileSync(
      path.join(dir, 'packages/api/a-first.hurl'),
      '# The owner adds a fourth item\nPOST {{api}}/items\nAuthorization: Bearer {{owner}}\n{"name": "Glue", "price": 2}\nHTTP 201\n',
    );
    gitIn(dir, 'add', '-A');
    gitIn(dir, 'commit', '-qm', 'A call file that writes');
    gitIn(dir, 'checkout', '-qb', 'same');
    gitIn(dir, 'commit', '-q', '--allow-empty', '-m', 'Nothing changes');
    await cli(dir, 'run', `${CALLS}#The owner sees every item`, '--on', 'writes');
    const c = (await cli(dir, 'compare', '--base', 'writes', '--json')).json as Comparison;
    const countsAfterTheWritingFileOnEachSide = c.scenarios.find(
      (s) => s.scenario.id === `${CALLS}#The owner sees every item`,
    )!;
    expect(c.line).toBe('7 as on the base · 2 fail on the head (2 on the base too)');
    expect(countsAfterTheWritingFileOnEachSide.verdict).toBe('fails');
    expect(countsAfterTheWritingFileOnEachSide.failsOnBase).toBe(true);
  });
});

describe('what proving on a real product found', () => {
  it('writes a checkout’s own folder as {{checkout}}, so a base worktree and the head answer alike', async () => {
    const dir = scratch({
      'rehearse.yaml':
        "base: main\nservices:\n  api:\n    up: node where.mjs {{port}}\n    port: auto\n    ready: http://127.0.0.1:{{port}}/\nscenarios:\n  calls: ['*.hurl']\n",
      'where.mjs':
        "require('node:http').createServer((q, r) => r.end(JSON.stringify({ dir: process.cwd() }))).listen(Number(process.argv[2]), '127.0.0.1');\n".replace(
          "require('node:http')",
          "(await import('node:http'))",
        ),
      'where.hurl': '# It says where it runs\nGET {{api}}/\nHTTP 200\n',
      '.gitignore': '.rehearse\n',
    });
    gitIn(dir, 'init', '-q', '-b', 'main');
    gitIn(dir, 'add', '-A');
    gitIn(dir, 'commit', '-qm', 'Where');
    gitIn(dir, 'checkout', '-qb', 'same');
    gitIn(dir, 'commit', '-q', '--allow-empty', '-m', 'Nothing changes');
    const c = (await cli(dir, 'compare', '--base', 'main', '--json')).json as Comparison;
    expect(c.scenarios.map((s) => s.verdict)).toEqual(['same']);
    const o = (await cli(dir, 'run', 'where.hurl#It says where it runs', '--json')).json as {
      observed: { body: { dir: string } };
    };
    expect(o.observed.body.dir).toBe('{{checkout}}');
  });
});

describe('what the phase 5 review found', () => {
  it('writes the manifest’s folder the same on both sides when it sits in the checkout', async () => {
    const dir = scratch({
      'rehearse.yaml': "base: main\nscenarios:\n  files: ['*.rehearse.yaml']\n",
      'where.rehearse.yaml':
        "name: It names the data beside the manifest\nrun: echo '{{manifest}}/data/prices.csv' > {{output}}/o.txt\noutput:\n  file: o.txt\n  layout: lines\n",
      '.gitignore': '.rehearse\n',
    });
    gitIn(dir, 'init', '-q', '-b', 'main');
    gitIn(dir, 'add', '-A');
    gitIn(dir, 'commit', '-qm', 'Where');
    gitIn(dir, 'checkout', '-qb', 'same');
    gitIn(dir, 'commit', '-q', '--allow-empty', '-m', 'Nothing changes');
    const c = (await cli(dir, 'compare', '--base', 'main', '--json')).json as Comparison;
    expect(c.line).toBe('1 as on the base');
  });

  it('places only whole folders: /w/repo is not inside /w/repo2', async () => {
    const { placedIn } = await import('../src/run/index.ts');
    expect(placedIn({ a: '/w/repo/x and /w/repo2/y' }, [['/w/repo', '{{checkout}}']])).toEqual({
      a: '{{checkout}}/x and /w/repo2/y',
    });
  });

  it('places a folder that ends a sentence, but not one whose name goes on, like repo.old or repo-2', async () => {
    const { placedIn } = await import('../src/run/index.ts');
    expect(
      placedIn({ a: 'Nothing to do in /w/repo. Not /w/repo.old, nor /w/repo-2.' }, [
        ['/w/repo', '{{checkout}}'],
      ]),
    ).toEqual({ a: 'Nothing to do in {{checkout}}. Not /w/repo.old, nor /w/repo-2.' });
  });

  it('writes a folder the same on both sides when a sentence ends on it', async () => {
    const dir = scratch({
      'rehearse.yaml': "base: main\nscenarios:\n  files: ['*.rehearse.yaml']\n",
      'where.rehearse.yaml':
        "name: It ends a sentence on a folder\nrun: echo '{{manifest}}/data/prices.csv was read. Nothing to do in {{checkout}}.' > {{output}}/o.txt\noutput:\n  file: o.txt\n  layout: lines\n",
      '.gitignore': '.rehearse\n',
    });
    gitIn(dir, 'init', '-q', '-b', 'main');
    gitIn(dir, 'add', '-A');
    gitIn(dir, 'commit', '-qm', 'Where');
    gitIn(dir, 'checkout', '-qb', 'same');
    gitIn(dir, 'commit', '-q', '--allow-empty', '-m', 'Nothing changes');
    const c = (await cli(dir, 'compare', '--base', 'main', '--json')).json as Comparison;
    expect(c.line).toBe('1 as on the base');
  });
});

describe('where a run sits, written as placeholders', () => {
  it('places a folder by the path it really has too, as a symlinked /tmp gives it', async () => {
    const { placedIn } = await import('../src/run/index.ts');
    const real = scratch();
    const link = path.join(scratch(), 'link');
    symlinkSync(real, link);
    expect(placedIn({ a: `${real}/x` }, [[link, '{{checkout}}']])).toEqual({ a: '{{checkout}}/x' });
  });

  it('places the longest folder first, so a folder inside another keeps its own placeholder', async () => {
    const { placedIn } = await import('../src/run/index.ts');
    expect(
      placedIn({ a: '/w/repo/rehearse/data.csv and /w/repo/x' }, [
        ['/w/repo', '{{checkout}}'],
        ['/w/repo/rehearse', '{{manifest}}'],
      ]),
    ).toEqual({ a: '{{manifest}}/data.csv and {{checkout}}/x' });
  });
});

describe('where a comparison is kept', () => {
  it('keeps a comparison of a few scenarios beside the whole one, never in its place', async () => {
    const dir = scratch({
      'rehearse.yaml': "base: main\nscenarios:\n  files: ['*.rehearse.yaml']\n",
      'one.rehearse.yaml':
        'name: One\nrun: echo one > {{output}}/o.txt\noutput:\n  file: o.txt\n  layout: lines\n',
      'two.rehearse.yaml':
        'name: Two\nrun: echo two > {{output}}/o.txt\noutput:\n  file: o.txt\n  layout: lines\n',
      '.gitignore': '.rehearse\n',
    });
    gitIn(dir, 'init', '-q', '-b', 'main');
    gitIn(dir, 'add', '-A');
    gitIn(dir, 'commit', '-qm', 'Two scenarios');
    gitIn(dir, 'checkout', '-qb', 'same');
    gitIn(dir, 'commit', '-q', '--allow-empty', '-m', 'Nothing changes');
    const kept = (name: string) =>
      JSON.parse(readFileSync(path.join(dir, '.rehearse/compare', name), 'utf8')) as Comparison;
    await cli(dir, 'compare', '--base', 'main', '--json');
    await cli(dir, 'compare', '--base', 'main', 'one.rehearse.yaml', '--json');
    expect(kept('latest.json').line).toBe('2 as on the base');
    expect(kept('latest-partial.json').line).toBe('1 as on the base');
  });
});
