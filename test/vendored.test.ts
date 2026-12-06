import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';

const ACTA = path.join(import.meta.dirname, '..', 'schema', 'vendor', 'acta', 'v1');
const closed = (node: unknown): boolean =>
  Array.isArray(node)
    ? node.some(closed)
    : node !== null &&
      typeof node === 'object' &&
      ((node as Record<string, unknown>).additionalProperties === false || Object.values(node).some(closed));

describe("Acta's v1 schemas, copied", () => {
  it('compile on their own, keep their Acta $id, and stay open', () => {
    const files = readdirSync(ACTA).filter((f) => f.endsWith('.schema.json'));
    expect(files.sort()).toEqual([
      'canonical.schema.json',
      'check.schema.json',
      'record.schema.json',
      'run-model.schema.json',
    ]);
    for (const file of files) {
      const schema = JSON.parse(readFileSync(path.join(ACTA, file), 'utf8')) as { $id: string };
      expect(schema.$id).toBe(`https://acta.kurvball.ca/schema/v1/${file}`);
      expect(() => new Ajv2020({ strict: false }).compile(schema)).not.toThrow();
      expect(closed(schema)).toBe(false);
    }
  });

  it("give the speaker on a person's try the shape of Acta's Speaker", () => {
    type Shape = { required: string[]; properties: Record<string, { enum?: string[] }> };
    const read = (file: string) => JSON.parse(readFileSync(file, 'utf8')) as { $defs: Record<string, Shape> };
    const acta = read(path.join(ACTA, 'record.schema.json')).$defs.Speaker!;
    const own = read(path.join(ACTA, '..', '..', '..', 'v1', 'common.schema.json')).$defs.speaker!;
    expect(Object.keys(own.properties).sort()).toEqual(Object.keys(acta.properties).sort());
    expect(own.required).toEqual(acta.required);
    expect(own.properties.kind!.enum).toEqual(acta.properties.kind!.enum);
  });
});
