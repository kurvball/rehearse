import { readFileSync } from 'node:fs';
import path from 'node:path';
import { SCHEMA_DIR, type SchemaName } from '../schema.ts';
import type { JsonSchema } from './tool.ts';

const read = new Map<string, JsonSchema>();

function fileOf(name: string): JsonSchema {
  const known = read.get(name);
  if (known) return known;
  const schema = JSON.parse(readFileSync(path.join(SCHEMA_DIR, name), 'utf8')) as JsonSchema;
  read.set(name, schema);
  return schema;
}

const unescaped = (segment: string) => segment.replace(/~1/g, '/').replace(/~0/g, '~');

function pointedAt(schema: JsonSchema, pointer: string): unknown {
  return pointer
    .split('/')
    .slice(1)
    .map(unescaped)
    .reduce<unknown>((node, key) => (node as JsonSchema)[key], schema);
}

function inlined(node: unknown, file: string, within: readonly string[]): unknown {
  if (Array.isArray(node)) return node.map((n) => inlined(n, file, within));
  if (node === null || typeof node !== 'object') return node;
  const { $ref, ...rest } = node as JsonSchema;
  const own = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, inlined(v, file, within)]));
  if (typeof $ref !== 'string') return own;
  const [target, pointer = ''] = $ref.split('#');
  const into = target || file;
  const place = `${into}#${pointer}`;
  if (within.includes(place)) throw new Error(`${place} refers to itself, so it can't be inlined.`);
  const resolved = inlined(pointedAt(fileOf(into), pointer), into, [...within, place]);
  return Object.keys(own).length ? { allOf: [resolved], ...own } : resolved;
}

export function outputSchemaOf(name: SchemaName): JsonSchema {
  const file = `${name}.schema.json`;
  const whole = inlined(fileOf(file), file, []) as JsonSchema;
  const withoutDefs = Object.fromEntries(Object.entries(whole).filter(([key]) => key !== '$defs'));
  return { ...withoutDefs, type: 'object' };
}
