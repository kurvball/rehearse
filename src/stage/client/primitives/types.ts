import type { ReachScript } from '@kurvball/ashlar/reach';

export type Mode = 'base' | 'head' | 'diff';

export type Side = 'base' | 'head';

export interface Difference {
  path: string;
  base: string;
  head: string;
  count: number;
}

export interface Observation {
  ok: boolean;
  failures: { line?: number; step?: number; text: string; expected: string | null; got: string | null }[];
  broke: { step: string; says: string } | null;
  observed: Record<string, unknown> | null;
  artifacts?: { kind: string; path: string; label?: string; name?: string }[];
  standins?: { name: string; replaces: string; fidelity: string; real: boolean }[];
  at?: string;
}

export interface Compared {
  verdict: string;
  said: string | null;
  why: string | null;
  differences: Difference[];
  failsOnBase: boolean;
  setAside: Record<string, number>;
}

export interface Detail {
  scenario: {
    id: string;
    kind: string;
    name: string;
    file: string;
    line?: number;
    area: string;
    world: string | null;
    person: string | null;
  };
  spec: Record<string, unknown> | null;
  comparison: Compared | null;
  base: Observation | null;
  head: Observation | null;
  notRun?: { side: Side; step: string; says: string }[];
}

export interface Row {
  id: string;
  kind: string;
  name: string;
  file: string;
  line?: number;
  area: string;
  verdict: string | null;
}

export interface Index {
  head: { path: string; ref?: string | null; commit: string | null; dirty: boolean };
  base: { ref: string | null; commit: string | null };
  line: string | null;
  scenarios: Row[];
  people: string[];
  person: string | null;
  worlds: string[];
  world: string | null;
  you: Speaker | null;
}

export interface Speaker {
  kind: 'person' | 'agent' | 'teammate' | 'system';
  name: string;
  onBehalfOf?: string;
}

export interface Try {
  works: boolean;
  note: string;
  speaker?: Speaker;
  mode: string;
  at: string;
}

export type DetailWithTries = Detail & { tries: Try[] };

export interface StageReach extends ReachScript {
  readonly service: 'stage';
  readonly start: string;
}
