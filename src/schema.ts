import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { Ajv2020, type ErrorObject, type ValidateFunction } from 'ajv/dist/2020.js';
import { PACKAGE_ROOT } from './version.ts';

export const SCHEMA_DIR = path.join(PACKAGE_ROOT, 'schema', 'v1');

export const SCHEMAS = [
  'manifest',
  'flow',
  'file-scenario',
  'announce',
  'services',
  'keys',
  'people',
  'worlds',
  'list',
  'observation',
  'comparison',
  'drive',
  'open',
  'stage',
  'static',
  'try',
  'error',
  'dependents',
  'check',
  'init',
  'validate',
  'up',
  'clean',
  'record',
  'inbox',
  'try-event',
  'try-events',
  'stage-state',
] as const;
export type SchemaName = (typeof SCHEMAS)[number];

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

let ajv: Ajv2020 | null = null;
const compiled = new Map<SchemaName, ValidateFunction>();

function load(): Ajv2020 {
  if (ajv) return ajv;
  const made = new Ajv2020({ allErrors: true, strict: false, allowUnionTypes: true });
  made.addFormat('date-time', ISO);
  for (const file of readdirSync(SCHEMA_DIR).filter((f) => f.endsWith('.schema.json')))
    made.addSchema(JSON.parse(readFileSync(path.join(SCHEMA_DIR, file), 'utf8')) as object);
  ajv = made;
  return made;
}

export const schemaId = (name: SchemaName | 'common'): string =>
  `https://rehearse.kurvball.ca/schema/v1/${name}.schema.json`;

export function validatorOf(name: SchemaName): ValidateFunction {
  const known = compiled.get(name);
  if (known) return known;
  const v = load().getSchema(schemaId(name));
  if (!v) throw new Error(`Rehearse has no schema named ${name}.`);
  compiled.set(name, v);
  return v;
}

export interface Invalid {
  at: string[];
  key?: string;
  says: string;
}

const segments = (pointer: string): string[] =>
  pointer
    .split('/')
    .slice(1)
    .map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));

export const placeOf = (at: readonly string[]): string =>
  at.length === 0
    ? 'the top'
    : at
        .map((s) => (/^\d+$/.test(s) ? `[${s}]` : s))
        .join('.')
        .replace(/\.\[/g, '[');

function words(e: ErrorObject): string {
  const at = segments(e.instancePath);
  const where = placeOf(at);
  const p = e.params as Record<string, unknown>;
  switch (e.keyword) {
    case 'additionalProperties':
      return `${where} has no field “${String(p.additionalProperty)}”.`;
    case 'required':
      return `${where} needs “${String(p.missingProperty)}”.`;
    case 'type':
      return `${where} should be ${String(p.type).split(',').join(' or ')}.`;
    case 'enum':
      return `${where} should be one of ${(p.allowedValues as unknown[]).map((v) => JSON.stringify(v)).join(', ')}.`;
    case 'const':
      return `${where} should be ${JSON.stringify(p.allowedValue)}.`;
    case 'pattern':
      return `${where} doesn't have the form it needs (${String(p.pattern)}).`;
    case 'propertyNames':
      return `${where} has a name that can't be used: “${String(p.propertyName)}”.`;
    case 'minItems':
      return `${where} needs at least ${String(p.limit)}.`;
    case 'minLength':
      return `${where} can't be empty.`;
    case 'minProperties':
      return `${where} needs at least one field.`;
    case 'maxProperties':
      return `${where} takes only one of its fields.`;
    default:
      return `${where} ${e.message ?? 'is not valid'}.`;
  }
}

const depthOf = (e: ErrorObject): number => segments(e.instancePath).length;
const namesAField = (e: ErrorObject): boolean =>
  e.keyword === 'additionalProperties' || e.keyword === 'required';
const isShapeMismatch = (e: ErrorObject): boolean => e.keyword === 'type';
const worthSayingFirst = (e: ErrorObject): number =>
  depthOf(e) * 10 + (namesAField(e) ? 5 : 0) - (isShapeMismatch(e) ? 3 : 0);

export function explain(errors: readonly ErrorObject[]): Invalid[] {
  const useful = errors.filter((e) => !['oneOf', 'anyOf', 'if', 'not', '$ref'].includes(e.keyword));
  const pool = useful.length ? useful : [...errors];
  const sorted = [...pool].sort((a, b) => worthSayingFirst(b) - worthSayingFirst(a));
  const seen = new Set<string>();
  const out: Invalid[] = [];
  for (const e of sorted) {
    const said = words(e);
    if (seen.has(said)) continue;
    seen.add(said);
    const p = e.params as Record<string, unknown>;
    const key =
      e.keyword === 'additionalProperties'
        ? String(p.additionalProperty)
        : e.keyword === 'propertyNames'
          ? String(p.propertyName)
          : undefined;
    out.push({ at: segments(e.instancePath), says: said, ...(key !== undefined && { key }) });
  }
  return out;
}

export function validate(name: SchemaName, value: unknown): Invalid[] {
  const v = validatorOf(name);
  return v(value) ? [] : explain(v.errors ?? []);
}
