import type { SchemaName } from '../schema.ts';

export type JsonSchema = Record<string, unknown>;

export interface Annotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
}

export interface Tool {
  name: string;
  description: string;
  inputSchema: JsonSchema & { type: 'object'; properties: Record<string, JsonSchema> };
  output: SchemaName;
  annotations: Annotations;
  failsWhenNotOk: boolean;
  argvOf(args: Readonly<Record<string, unknown>>): string[];
}
