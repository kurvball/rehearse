import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { SCHEMA_DIR, SCHEMAS, validate, validatorOf, type SchemaName } from '../src/schema.ts';
import { meets } from './helpers.ts';

const samples = path.join(SCHEMA_DIR, 'samples');

describe('the v1 schemas', () => {
  it('compile, every one', () => {
    for (const name of SCHEMAS) expect(typeof validatorOf(name)).toBe('function');
  });

  it('each have a sample that meets them', () => {
    const files = readdirSync(samples);
    for (const name of SCHEMAS) {
      const file = files.find((f) => f.startsWith(`${name}.`));
      expect(file, `a sample for ${name}`).toBeDefined();
      const text = readFileSync(path.join(samples, file!), 'utf8');
      meets(name, file!.endsWith('.json') ? JSON.parse(text) : parse(text));
    }
  });

  it('say what is wrong, at the place it is wrong', () => {
    const bad = validate('manifest', { services: { api: { up: 'x', readdy: 'http://x' } } });
    expect(bad[0]).toMatchObject({ at: ['services', 'api'], key: 'readdy' });
    expect(bad[0]!.says).toBe('services.api has no field “readdy”.');
  });

  it('refuse a person with a reserved name', () => {
    expect(validate('manifest', { people: { nobody: {} } })[0]!.says).toContain('nobody');
  });

  it('keep drive results in the drive result shape', () => {
    const failed = {
      v: 1,
      ok: false,
      command: 'click',
      ms: 3,
      failure: 'not_found',
      says: 'Nothing on screen is named “Save”.',
      driver: 'service',
    };
    meets('drive', failed);
    expect(validate('drive', { ...failed, says: undefined })).not.toEqual([]);
  });

  it('take a failure word they don’t know yet, since the contract only grows', () => {
    const failed = {
      v: 1,
      ok: false,
      command: 'click',
      ms: 3,
      failure: 'gone',
      says: 'Nothing on screen is named “Save”.',
      driver: 'service',
    };
    expect(validate('drive', failed)).toEqual([]);
  });

  it('take a flow step of each kind, and refuse a step of two kinds', () => {
    meets('flow', {
      name: 'x',
      steps: [
        { click: 'Save', role: 'button' },
        { type: 'hi' },
        { key: 'ControlOrMeta+j' },
        { snapshot: 'Saved' },
      ],
    });
    expect(validate('flow', { name: 'x', steps: [{ click: 'Save', key: 'Enter' }] })).not.toEqual([]);
    expect(validate('flow', { name: 'x', steps: [{ key: 'Hyper+q' }] })).not.toEqual([]);
  });

  it('are all valid JSON with an $id under schema/v1', () => {
    for (const f of readdirSync(SCHEMA_DIR).filter((x) => x.endsWith('.schema.json'))) {
      const s = JSON.parse(readFileSync(path.join(SCHEMA_DIR, f), 'utf8')) as { $id: string };
      expect(s.$id.endsWith(`/schema/v1/${f}`)).toBe(true);
    }
  });
});

export type { SchemaName };

describe('a schema’s mistakes', () => {
  it('say the deepest first, and a named field before a shape mismatch', () => {
    const deep = validate('manifest', { services: { api: { up: 'x', readdy: 1, port: 'x' } } });
    expect(deep[0]!.at).toEqual(['services', 'api', 'port']);
    const ready = validate('manifest', { services: { api: { up: 'x', ready: { lgo: 'x' } } } });
    expect(ready.map((i) => i.says)).toEqual([
      'services.api.ready has no field “lgo”.',
      'services.api.ready should be string.',
    ]);
  });
});
