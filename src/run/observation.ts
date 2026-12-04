import type { Artifact, Broke, Failure, StandinUse } from '../kinds/index.ts';
import type { ScenarioRef } from '../scenarios/index.ts';

export interface CheckoutInfo {
  path: string;
  ref: string | null;
  commit: string | null;
  dirty: boolean;
}

export interface Observation {
  v: 1;
  ok: boolean;
  scenario: ScenarioRef;
  checkout: CheckoutInfo;
  world: string | null;
  person: string | null;
  standins: StandinUse[];
  failures: Failure[];
  broke: Broke | null;
  observed: Record<string, unknown> | null;
  artifacts: Artifact[];
  ms: number;
  at: string;
  rehearse: string;
  runner: string;
  cacheKey: string | null;
  cached: boolean;
}
