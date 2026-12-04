import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { addedChangesets, announcedByChangesets, announcedIn } from '../src/compare/changesets.ts';

const PRICES = [
  '---',
  "'@acme/shop': minor",
  '---',
  '',
  'Prices are sent and written',
  'with two decimals.',
  '',
  'A second paragraph, for the release notes only.',
  '',
  '```announce',
  'rehearse: packages/api/items.hurl#The owner sees every item',
  '# a comment',
  '',
  'rehearse: packages/report/*.rehearse.yaml — The report rounds once, at the end.',
  'cast: pricing-assistant',
  'marquee: anything at all',
  '```',
  '',
].join('\n');

describe('a changeset read as intent', () => {
  it('announces each rehearse: line, with the summary as its why unless it gives its own', () => {
    expect(announcedIn(PRICES, '.changeset/prices.md')).toEqual([
      {
        scenario: 'packages/api/items.hurl#The owner sees every item',
        why: 'Prices are sent and written with two decimals.',
        file: '.changeset/prices.md',
        line: 11,
      },
      {
        scenario: 'packages/report/*.rehearse.yaml',
        why: 'The report rounds once, at the end.',
        file: '.changeset/prices.md',
        line: 14,
      },
    ]);
  });

  it('adds up several blocks, and reads none inside another fenced block', () => {
    const text = [
      'Two blocks.',
      '',
      '```announce',
      'rehearse: a.hurl',
      '```',
      '',
      '````md',
      '```announce',
      'rehearse: only-an-example.hurl',
      '```',
      '````',
      '',
      '~~~announce',
      'rehearse: b.hurl',
      '~~~',
    ].join('\n');
    expect(announcedIn(text, 'x.md').map((a) => a.scenario)).toEqual(['a.hurl', 'b.hurl']);
  });

  it('reads an empty changeset, and one with no block', () => {
    expect(
      announcedIn('---\n---\n\nA scenario moves.\n\n```announce\nrehearse: a.hurl\n```\n', 'x.md'),
    ).toEqual([{ scenario: 'a.hurl', why: 'A scenario moves.', file: 'x.md', line: 7 }]);
    expect(announcedIn('---\n"@acme/shop": patch\n---\n\nA fix.\n', 'x.md')).toEqual([]);
  });

  it('refuses a line it cannot read, naming the file and the line', () => {
    const read = () => announcedIn('A change.\n\n```announce\nrehearse a.hurl\n```\n', '.changeset/x.md');
    expect(read).toThrow(/^\.changeset\/x\.md:4: Rehearse can't read “rehearse a\.hurl”/);
    expect(() => announcedIn('A change.\n\n```announce\nrehearse:\n```\n', 'x.md')).toThrow(
      /names no scenario/,
    );
    expect(() => announcedIn('---\n---\n\n```announce\nrehearse: a.hurl\n```\n', 'x.md')).toThrow(
      /with no why/,
    );
    expect(
      announcedIn('---\n---\n\n```announce\nrehearse: a.hurl — Its own why.\n```\n', 'x.md')[0]?.why,
    ).toBe('Its own why.');
  });
});

describe('the changesets a change adds', () => {
  it('are on the head and not on the base, without Changesets’ own files', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'rehearse-changesets-'));
    const write = (side: string, name: string, text: string) => {
      mkdirSync(path.join(root, side, '.changeset'), { recursive: true });
      writeFileSync(path.join(root, side, '.changeset', name), text);
    };
    for (const side of ['base', 'head']) {
      write(side, 'config.json', '{}');
      write(side, 'README.md', '```announce\nrehearse: never.hurl\n```\n');
      write(side, 'old.md', 'Old.\n\n```announce\nrehearse: old.hurl\n```\n');
    }
    write('head', 'new.md', 'New.\n\n```announce\nrehearse: new.hurl\n```\n');
    write('head', 'b-quiet.md', '---\n---\n\nNothing to announce.\n');
    const base = path.join(root, 'base');
    const head = path.join(root, 'head');
    expect(addedChangesets(base, head)).toEqual(['.changeset/b-quiet.md', '.changeset/new.md']);
    expect(announcedByChangesets(base, head)).toEqual([
      { scenario: 'new.hurl', why: 'New.', file: '.changeset/new.md', line: 4 },
    ]);
    expect(addedChangesets(path.join(root, 'none'), base)).toEqual(['.changeset/old.md']);
  });
});
