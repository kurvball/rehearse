import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { manifestFrom } from '../src/manifest/index.ts';
import { parseHurl } from '../src/kinds/index.ts';
import { findFiles } from '../src/scenarios/index.ts';
import { meets } from './helpers.ts';

const EXAMPLES = path.join(import.meta.dirname, '..', 'examples');

describe.each(readdirSync(EXAMPLES))('the %s example meets the contract without its clones', (name) => {
  const dir = path.join(EXAMPLES, name);

  it('has a manifest Rehearse reads, and an announcement that meets its schema', () => {
    const file = path.join(dir, 'rehearse.yaml');
    expect(() => manifestFrom(readFileSync(file, 'utf8'), file)).not.toThrow();
    meets('announce', parse(readFileSync(path.join(dir, 'announce.yaml'), 'utf8')));
  });

  it('adopts scenario files that each read', () => {
    const adopt = path.join(dir, 'adopt');
    for (const f of findFiles(adopt, ['**/*.rehearse.yaml']))
      meets('file-scenario', parse(readFileSync(path.join(adopt, f), 'utf8')));
    for (const f of findFiles(adopt, ['**/*.flow.yaml']))
      meets('flow', parse(readFileSync(path.join(adopt, f), 'utf8')));
    for (const f of findFiles(adopt, ['**/*.hurl']))
      expect(parseHurl(readFileSync(path.join(adopt, f), 'utf8'), f).calls.length).toBeGreaterThan(0);
  });

  it('keeps the comparison its proof made, meeting the comparison schema', () => {
    const c = JSON.parse(readFileSync(path.join(dir, 'compare.json'), 'utf8')) as {
      base: { ok: boolean };
      scenarios: { scenario: { kind: string } }[];
    };
    meets('comparison', c);
    expect(c.base.ok).toBe(true);
    expect(new Set(c.scenarios.map((s) => s.scenario.kind))).toEqual(
      new Set(['piece', 'flow', 'call', 'file']),
    );
  });
});
