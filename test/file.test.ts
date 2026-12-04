import { describe, expect, it } from 'vitest';
import { entryLayout, parseDelimited, parseFixed, readZip, runnerOf } from '../src/kinds/index.ts';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { noCounts, noRules } from '../src/compare/index.ts';
import { manifestFrom } from '../src/manifest/index.ts';
import { readScenarios } from '../src/scenarios/index.ts';
import { cli, scratch, uncompressedZipOf } from './helpers.ts';

describe('file layouts', () => {
  it('read CSV as RFC 4180 does: quotes, doubled quotes, line breaks inside quotes', () => {
    expect(parseDelimited('a,b\n"x, y","say ""hi"""\n"two\nlines",3\n', ',')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
      ['two\nlines', '3'],
    ]);
    expect(parseDelimited('a\tb\r\n1\t2\r\n', '\t')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('read fixed-width rows by each column’s start and width', () => {
    expect(
      parseFixed('P-1       -21   \nN-2       2     \n', [
        { name: 'sku', start: 1, width: 10 },
        { name: 'item_quantity', start: 11, width: 6 },
      ]),
    ).toEqual([
      ['P-1', '-21'],
      ['N-2', '2'],
    ]);
  });

  it('read a zip’s entries, and pick each one’s layout by glob', () => {
    const zip = readZip(
      uncompressedZipOf({ 'deliverables/brief.md': '# Brief\n', 'data/rows.csv': 'a\n1\n' }),
    );
    expect(zip.map((e) => [e.name, e.data.toString()])).toEqual([
      ['data/rows.csv', 'a\n1\n'],
      ['deliverables/brief.md', '# Brief\n'],
    ]);
    expect(entryLayout('data/rows.csv', { '**/*.csv': 'csv' })).toBe('csv');
    expect(entryLayout('deliverables/brief.md', { '**/*.csv': 'csv' })).toBe('lines');
  });
});

describe('a zip output, entry by entry', () => {
  it('compares only that a skipped entry is there, and reads an archive inside the archive', async () => {
    const dir = scratch({
      'rehearse.yaml': "checkout: .\nscenarios:\n  files: ['*.rehearse.yaml']\n",
      'pack.rehearse.yaml':
        "name: A package\ninput:\n  file: in.zip\nrun: cp {{input}} {{output}}/out.zip\noutput:\n  file: out.zip\n  layout: zip\n  entries:\n    '**/*.pdf': skip\n    '**/*.docx': zip\n",
    });
    const make = (pdf: string, doc: string) =>
      writeFileSync(
        path.join(dir, 'in.zip'),
        uncompressedZipOf({
          'a.md': '# A\n',
          'a.pdf': pdf,
          'a.docx': uncompressedZipOf({ 'word/document.xml': doc }).toString('latin1'),
        }),
      );
    make('%PDF made at 10:00', '<w:t>Hello</w:t>');
    const first = (await cli(dir, 'run', 'pack.rehearse.yaml', '--json')).json as {
      observed: { outputs: { entries: { file: string; layout: string; entries?: { file: string }[] }[] }[] };
    };
    const entries = first.observed.outputs[0]!.entries;
    expect(entries.map((e) => [e.file, e.layout])).toEqual([
      ['a.docx', 'zip'],
      ['a.md', 'lines'],
      ['a.pdf', 'skip'],
    ]);
    expect(entries[0]!.entries!.map((e) => e.file)).toEqual(['a.docx!word/document.xml']);
    const runner = await runnerOf('file');
    const m = manifestFrom(
      readFileSync(path.join(dir, 'rehearse.yaml'), 'utf8'),
      path.join(dir, 'rehearse.yaml'),
    );
    const s = (await readScenarios(m, dir)).scenarios[0]!;
    make('%PDF made at 11:00', '<w:t>Hello</w:t>');
    const second = (await cli(dir, 'run', 'pack.rehearse.yaml', '--json')).json as {
      observed: Record<string, unknown>;
    };
    expect(runner.compare(first.observed, second.observed, noRules(), noCounts(), s, m)).toEqual([]);
    make('%PDF made at 11:00', '<w:t>Hello there</w:t>');
    const third = (await cli(dir, 'run', 'pack.rehearse.yaml', '--json')).json as {
      observed: Record<string, unknown>;
    };
    expect(
      runner.compare(first.observed, third.observed, noRules(), noCounts(), s, m).map((d) => d.path),
    ).toEqual(['out.zip!a.docx!word/document.xml line 1']);
  });
});

describe('a JSON output, as a command’s contract', () => {
  it('sets aside the keys its scenario names, and still compares the rest', async () => {
    const dir = scratch({
      'rehearse.yaml': "checkout: .\nscenarios:\n  files: ['*.rehearse.yaml']\n",
      'status.rehearse.yaml':
        "name: The status, as --json prints it\nrun: cp status.json {{output}}/status.json\noutput:\n  file: status.json\n  layout: json\nsetAside:\n  keys: ['^ms$', '^version$']\n",
    });
    const observe = async (status: object) => {
      writeFileSync(path.join(dir, 'status.json'), JSON.stringify(status));
      return (
        (await cli(dir, 'run', 'status.rehearse.yaml', '--json')).json as {
          observed: Record<string, unknown>;
        }
      ).observed;
    };
    const runner = await runnerOf('file');
    const m = manifestFrom(
      readFileSync(path.join(dir, 'rehearse.yaml'), 'utf8'),
      path.join(dir, 'rehearse.yaml'),
    );
    const s = (await readScenarios(m, dir)).scenarios[0]!;
    const base = await observe({ v: 1, ok: true, ms: 120, version: '1.4.0', items: 3 });
    const counts = noCounts();
    expect(
      runner.compare(
        base,
        await observe({ v: 1, ok: true, ms: 95, version: '1.5.0', items: 3 }),
        noRules(),
        counts,
        s,
        m,
      ),
    ).toEqual([]);
    expect(counts.custom).toBe(2);
    expect(
      runner
        .compare(
          base,
          await observe({ v: 1, ok: true, ms: 95, version: '1.5.0', items: 4 }),
          noRules(),
          noCounts(),
          s,
          m,
        )
        .map((d) => d.path),
    ).toEqual(['status.json $.items']);
  });
});
