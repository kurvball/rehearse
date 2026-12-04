import type { Kind } from '../manifest/index.ts';

export interface Scenario {
  id: string;
  kind: Kind;
  name: string;
  file: string;
  abs: string;
  line: number | null;
  from: 'checkout' | 'manifest';
  area: string;
  definition: string;
  context?: string;
  world: string | null;
  person: string | null;
  service: string | null;
  covers: string[];
  contract?: boolean;
  spec: unknown;
}

export interface Refused {
  file: string;
  line?: number;
  says: string;
}

export interface ScenarioRef {
  id: string;
  kind: Kind;
  name: string;
  file: string;
  line?: number;
  area: string;
  from: 'checkout' | 'manifest';
  definition: string;
  contract?: true;
}

export const refOf = (s: Scenario): ScenarioRef => ({
  id: s.id,
  kind: s.kind,
  name: s.name,
  file: s.file,
  ...(s.line !== null && { line: s.line }),
  area: s.area,
  from: s.from,
  definition: s.definition,
  ...(s.contract === true && { contract: true as const }),
});
