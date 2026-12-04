import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import {
  announcedIn,
  gateAnswer,
  type Compared,
  type Comparison,
  type GateAnswer,
} from '../src/compare/index.ts';
import { cli, shop } from './helpers.ts';

const CHECK = JSON.parse(
  readFileSync(path.join(import.meta.dirname, 'fixtures', 'gate', 'check.schema.json'), 'utf8'),
) as { $id: string };
const ajv = new Ajv2020({ strict: false, allErrors: true });
ajv.addSchema(CHECK);
const isAnAnswer = ajv.getSchema(`${CHECK.$id}#/$defs/answer`)!;

function meetsTheGateAnswer(value: unknown): void {
  if (!isAnAnswer(value)) throw new Error(JSON.stringify(isAnAnswer.errors, null, 2));
}

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const PRICES = 'packages/api/items.hurl#The owner sees every item';
const REPORT = 'packages/report/weekly.rehearse.yaml';

describe('rehearse compare --gate', () => {
  it('answers as a gate: not ok, findings on their lines, the block to announce what was meant', async () => {
    const dir = shop();
    const out = await cli(
      dir,
      'compare',
      '--base',
      'main',
      '--gate',
      '--preview',
      'https://previews.example.com/pr-7/',
    );
    expect(out.code).toBe(1);
    const answer = out.json as GateAnswer;
    meetsTheGateAnswer(answer);
    expect(answer).toMatchObject({ v: 1, ok: false, tool: { name: 'rehearse' } });
    expect(answer.summary).toContain('2 changed without saying so');
    expect(answer.links[0]).toEqual({
      title: 'Stage preview',
      url: 'https://previews.example.com/pr-7/',
      kind: 'preview',
    });
    const errors = answer.annotations.filter((a) => a.level === 'error');
    expect(errors.map((a) => [a.title, a.file, a.line])).toEqual([
      ['Fails on the head', 'packages/api/items.hurl', 26],
      ['Changed without saying so', 'packages/api/items.hurl', 14],
      ['Changed without saying so', 'packages/report/weekly.rehearse.yaml', undefined],
    ]);
    for (const a of answer.annotations) expect(existsSync(path.join(dir, a.file))).toBe(true);
    const block = answer.details.slice(answer.details.indexOf('```announce'));
    expect(announcedIn(`Prices have two decimals.\n\n${block}`, 'x.md').map((a) => a.scenario)).toEqual([
      PRICES,
      REPORT,
    ]);
  });

  it('is ok once what changed was said', async () => {
    const dir = shop();
    const out = await cli(
      dir,
      'compare',
      '--base',
      'main',
      PRICES,
      REPORT,
      '--said',
      PRICES,
      '--said',
      REPORT,
      '--gate',
    );
    expect(out.code).toBe(0);
    const answer = out.json as GateAnswer;
    meetsTheGateAnswer(answer);
    expect(answer.ok).toBe(true);
    expect(answer.annotations.every((a) => a.level !== 'error')).toBe(true);
    expect(answer.details).not.toContain('```announce');
  });

  it('exits 2, never 1, when it cannot compare, and takes --preview only with --gate', async () => {
    const dir = shop();
    expect((await cli(dir, 'compare', '--gate', '--manifest', 'missing.yaml')).code).toBe(2);
    const noBase = await cli(dir, 'compare', '--gate', '--base', 'nope');
    expect(noBase.code).toBe(2);
    meetsTheGateAnswer(noBase.json);
    expect((noBase.json as GateAnswer).summary).toMatch(/^The base didn't come up/);
    expect(
      (await cli(dir, 'compare', '--gate', '--preview', `https://x.example/${'a'.repeat(2_000)}`)).code,
    ).toBe(2);
    expect((await cli(dir, 'compare', '--gate', '--world', 'nowhere')).code).toBe(2);
    expect((await cli(dir, 'compare', '--preview', 'https://x.example/')).code).toBe(2);
    expect((await cli(dir, 'compare', '--gate', '--preview', 'previews/pr-7')).code).toBe(2);
  });
});

describe('annotations for scenarios read beside the manifest', () => {
  it('land on the same files whichever checkout the head is', async () => {
    const dir = shop();
    const manifest = path.join(dir, 'rehearse.yaml');
    writeFileSync(
      manifest,
      readFileSync(manifest, 'utf8').replace(
        "calls: ['packages/**/*.hurl']",
        "calls: ['./packages/**/*.hurl']",
      ),
    );
    const files = async (...more: string[]) =>
      ((await cli(dir, 'compare', '--base', 'main', '--gate', ...more)).json as GateAnswer).annotations.map(
        (a) => a.file,
      );
    const here = await files();
    expect(here.filter((f) => f === 'packages/api/items.hurl').length).toBeGreaterThan(3);
    expect(await files('--head', 'HEAD')).toEqual(here);
  });
});

describe('a gate answer from a large comparison', () => {
  it('keeps its details under 10,000 characters, every fence closed, and says how many it left out', () => {
    const unsaid = (i: number): Compared =>
      ({
        scenario: {
          id: `api/many.hurl#Call ${i}`,
          kind: 'call',
          name: `Call ${i} answers`,
          file: 'api/many.hurl',
          line: i + 1,
        },
        verdict: 'unsaid',
        changed: true,
        said: null,
        edited: false,
        why: null,
        failsOnBase: false,
        failsOnHead: false,
        differences: [{ path: '$.body', base: 'x'.repeat(500), head: 'y'.repeat(500), count: 1 }],
        setAside: {},
        failures: [],
        baseFailures: [],
        cached: false,
        observations: { base: null, head: null },
      }) as unknown as Compared;
    const side = {
      checkout: { path: '/repo', ref: null, commit: null, dirty: false },
      ok: true,
      step: null,
      says: null,
      cached: 0,
    };
    const c = {
      v: 1,
      ok: false,
      base: side,
      head: side,
      line: '500 changed without saying so',
      scenarios: Array.from({ length: 500 }, (_, i) => unsaid(i)),
      notRun: [],
      gone: [],
    } as unknown as Comparison;
    const answer = gateAnswer(c, { fileOf: (s) => s.file, links: [], version: '1.0.0' });
    meetsTheGateAnswer(answer);
    expect(answer.details.length).toBeLessThanOrEqual(10_000);
    expect(answer.details.split('\n').filter((l) => l.startsWith('```')).length % 2).toBe(0);
    expect(answer.details).toMatch(/… and \d+ more: the full comparison is in the run\./);
    expect(answer.details).toMatch(
      /… and \d+ more: `rehearse announce --draft --format changeset` prints them all\./,
    );
    expect(answer.annotations).toHaveLength(500);
  });

  it('keeps ids, messages and Markdown within the contract, whatever a scenario is called or says', () => {
    const side = {
      checkout: { path: '/repo', ref: null, commit: null, dirty: false },
      ok: true,
      step: null,
      says: null,
      cached: 0,
    };
    const name = `@robin signs in \r===\r ${'very long name '.repeat(20)} 😀`;
    const failing = {
      scenario: { id: `api/a.hurl#${name}`, kind: 'call', name, file: 'api/a.hurl', line: 3 },
      verdict: 'fails',
      failsOnBase: false,
      failures: [{ text: `cc @octocat ${'x'.repeat(70_000)}`, expected: null, got: null }],
      differences: [],
    };
    const c = {
      v: 1,
      ok: false,
      base: side,
      head: side,
      line: `@team 1 fails on the head ${'·'.repeat(300)}`,
      scenarios: [failing],
      notRun: [],
      gone: [],
    } as unknown as Comparison;
    const answer = gateAnswer(c, { fileOf: (s) => s.file, links: [], version: '1.0.0' });
    meetsTheGateAnswer(answer);
    expect(answer.annotations[0]!.id.length).toBeLessThanOrEqual(200);
    expect(answer.details).not.toMatch(/@robin|@octocat|@team/);
    expect(answer.summary).not.toMatch(/@team/);
    expect(answer.details).not.toMatch(/\r/);
    expect(answer.details).not.toMatch(LONE_SURROGATE);
    expect(answer.summary).not.toMatch(LONE_SURROGATE);
  });
});

describe('the words a changeset announces, in a gate answer', () => {
  const detailsFor = (why: string) => {
    const side = {
      checkout: { path: '/repo', ref: null, commit: null, dirty: false },
      ok: true,
      step: null,
      says: null,
      cached: 0,
    };
    const said = {
      scenario: { id: 'api/a.hurl#Prices', kind: 'call', name: 'Prices', file: 'api/a.hurl', line: 3 },
      verdict: 'said',
      said: 'announced',
      why,
      differences: [],
    };
    const c = {
      v: 1,
      ok: true,
      base: side,
      head: side,
      line: '1 changed and said so',
      scenarios: [said],
      notRun: [],
      gone: [],
    } as unknown as Comparison;
    const answer = gateAnswer(c, { fileOf: (s) => s.file, links: [], version: '1.0.0' });
    meetsTheGateAnswer(answer);
    return answer.details;
  };

  it('keep their code spans, while a stray backtick, HTML and a mention stay plain', () => {
    expect(
      detailsFor('Prices show `two decimals`, and ``a ` b`` too; a stray ` stays, <b>bold</b> | @robin'),
    ).toContain(
      'announced: Prices show `two decimals`, and ``a ` b`` too; a stray \\` stays, \\<b\\>bold\\</b\\> \\| @\u2060robin',
    );
  });

  it('pair backtick runs as Markdown does, so no escape or tag reaches past a span', () => {
    expect(detailsFor('\\`a`b`')).toContain('announced: \\\\`a`b\\`');
    expect(detailsFor('`<!-- x` -->')).toContain('announced: `<!-- x` --\\>');
    expect(detailsFor('``a`')).toContain('announced: \\`\\`a\\`');
  });
});
