import { existsSync, readFileSync } from 'node:fs';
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
    expect((await cli(dir, 'compare', '--gate', '--world', 'nowhere')).code).toBe(2);
    expect((await cli(dir, 'compare', '--preview', 'https://x.example/')).code).toBe(2);
    expect((await cli(dir, 'compare', '--gate', '--preview', 'previews/pr-7')).code).toBe(2);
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
});
