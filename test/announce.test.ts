import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { announcedIn, type Comparison } from '../src/compare/index.ts';
import { cli, gitIn, meets, scratch, shop } from './helpers.ts';

const CALLS = 'packages/api/items.hurl';
const REPORT = 'packages/report/weekly.rehearse.yaml';

const readBack = (block: string) =>
  announcedIn(block, '.changeset/drafted.md').map(({ scenario, why }) => ({ scenario, why }));

describe('rehearse announce --draft', () => {
  it('proposes the scenarios that changed without saying so, each with what changed first', async () => {
    const dir = shop();
    const draft = await cli(dir, 'announce', '--draft', '--base', 'main', '--json');
    expect(draft.code).toBe(0);
    meets('announce', draft.json);
    expect(draft.json).toEqual({
      v: 1,
      changes: [
        { scenario: `${CALLS}#The owner sees every item`, why: '$.items[*].price: 3.5 → "3.50"' },
        { scenario: REPORT, why: 'weekly.csv column 3 "price": "3.5" → "3.50"' },
      ],
    });

    const c = (await cli(dir, 'compare', '--base', 'main', '--json')).json as Comparison;
    const unsaid = c.scenarios.filter((s) => s.verdict === 'unsaid').map((s) => s.scenario.id);
    expect((draft.json as { changes: { scenario: string }[] }).changes.map((x) => x.scenario)).toEqual(
      unsaid,
    );

    const block = await cli(dir, 'announce', '--draft', '--base', 'main', '--format', 'changeset');
    expect(block.text).toBe(
      [
        '```announce',
        `rehearse: ${CALLS}#The owner sees every item — $.items[*].price: 3.5 → "3.50"`,
        `rehearse: ${REPORT} — weekly.csv column 3 "price": "3.5" → "3.50"`,
        '```',
        '',
      ].join('\n'),
    );
    expect(readBack(block.text)).toEqual((draft.json as { changes: unknown[] }).changes);

    const asYaml = await cli(dir, 'announce', '--draft', '--base', 'main');
    expect(parse(asYaml.text)).toEqual({ changes: (draft.json as { changes: unknown[] }).changes });

    const announced = await cli(
      dir,
      'announce',
      '--draft',
      '--base',
      'main',
      '--said',
      'packages/report/**',
      '--json',
    );
    expect(announced.json).toEqual({
      v: 1,
      changes: [{ scenario: `${CALLS}#The owner sees every item`, why: '$.items[*].price: 3.5 → "3.50"' }],
    });

    const nothing = await cli(
      dir,
      'announce',
      '--draft',
      '--base',
      'main',
      CALLS + '#The shop says it is up',
      '--json',
    );
    expect(nothing.json).toEqual({ v: 1, changes: [] });
    expect(
      (await cli(dir, 'announce', '--draft', '--base', 'main', 'nothing', '--format', 'changeset')).text,
    ).toBe('```announce\n```\n');
  });

  it('refuses when the base doesn’t come up, as compare says it', async () => {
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
    const out = await cli(dir, 'announce', '--draft', '--base', 'main', '--json');
    expect(out.code).toBe(1);
    meets('error', out.json);
    expect(out.json).toMatchObject({
      error: { code: 'not_compared', says: expect.stringMatching(/^The base didn't come up \(up\): /) },
    });
  });
});

describe('rehearse announce', () => {
  it('prints what compare would read: the file, the changesets the change adds, then each --said', async () => {
    const dir = shop();
    mkdirSync(path.join(dir, '.rehearse'), { recursive: true });
    writeFileSync(
      path.join(dir, '.rehearse', 'announce.yaml'),
      `changes:\n  - scenario: "${CALLS}#The shop names itself"\n    why: The shop is now called The Shop.\n`,
    );
    mkdirSync(path.join(dir, '.changeset'), { recursive: true });
    writeFileSync(
      path.join(dir, '.changeset', 'prices.md'),
      [
        '---',
        "'shop': minor",
        '---',
        '',
        'Prices are sent with two decimals.',
        '',
        '```announce',
        `rehearse: ${CALLS}#The owner sees every item`,
        `rehearse: ${REPORT} — The report writes prices with two decimals.`,
        'cast: pricing-assistant',
        '```',
        '',
      ].join('\n'),
    );
    const out = await cli(
      dir,
      'announce',
      '--announce-from',
      'changesets',
      '--said',
      'packages/web/**',
      '--json',
    );
    expect(out.code).toBe(0);
    meets('announce', out.json);
    const changes = [
      { scenario: `${CALLS}#The shop names itself`, why: 'The shop is now called The Shop.' },
      { scenario: `${CALLS}#The owner sees every item`, why: 'Prices are sent with two decimals.' },
      { scenario: REPORT, why: 'The report writes prices with two decimals.' },
      { scenario: 'packages/web/**', why: 'Said on the command line.' },
    ];
    expect(out.json).toEqual({ v: 1, changes });

    const words = await cli(dir, 'announce', '--announce-from', 'changesets', '--said', 'packages/web/**');
    expect(parse(words.text)).toEqual({ changes });
    const block = await cli(
      dir,
      'announce',
      '--announce-from',
      'changesets',
      '--said',
      'packages/web/**',
      '--format',
      'changeset',
    );
    expect(readBack(block.text)).toEqual(changes);

    expect((await cli(dir, 'announce', '--json')).json).toEqual({ v: 1, changes: [changes[0]] });

    gitIn(dir, 'add', '-A');
    gitIn(dir, 'commit', '-qm', 'Announce the prices');
    gitIn(dir, 'branch', 'announced');
    const fromTheBranch = await cli(
      dir,
      'announce',
      '--announce-from',
      'changesets',
      '--base',
      'announced',
      '--json',
    );
    expect(fromTheBranch.json).toEqual({ v: 1, changes: [changes[0]] });
    const onTheCommit = await cli(
      dir,
      'announce',
      '--announce-from',
      'changesets',
      '--head',
      'announced',
      '--json',
    );
    expect(onTheCommit.json).toEqual({ v: 1, changes: changes.slice(0, 3) });
  });

  it('compares only for a draft, and says which formats it prints', async () => {
    const dir = scratch({ 'rehearse.yaml': 'base: main\n' });
    const world = await cli(dir, 'announce', '--world', 'stocked', '--json');
    expect(world.code).toBe(2);
    expect(world.json).toMatchObject({
      error: { code: 'usage', says: '--world needs --draft: only a draft compares.' },
    });
    expect((await cli(dir, 'announce', 'a.hurl', '--fresh', '--json')).json).toMatchObject({
      error: { says: 'Scenario ids and --fresh need --draft: only a draft compares.' },
    });
    expect((await cli(dir, 'announce', '--format', 'json', '--json')).json).toMatchObject({
      error: { code: 'usage', says: '--format takes yaml or changeset, not “json”.' },
    });
    expect((await cli(dir, 'announce', '--json')).json).toEqual({ v: 1, changes: [] });
    expect((await cli(dir, 'announce')).text).toBe('changes: []\n');
  });
});
