import type { Artifact, Broke, Failure, StandinUse } from '../kinds/index.ts';
import type { ScenarioRef } from '../scenarios/index.ts';

export interface CheckoutInfo {
  path: string;
  ref: string | null;
  commit: string | null;
  dirty: boolean;
  repositories?: Record<string, CheckoutInfo>;
}

export const withCopies = (
  info: CheckoutInfo,
  copies: Readonly<Record<string, CheckoutInfo>> | undefined,
): CheckoutInfo => (copies && Object.keys(copies).length ? { ...info, repositories: { ...copies } } : info);

export const dirtyAnywhere = (info: CheckoutInfo): boolean =>
  info.dirty || Object.values(info.repositories ?? {}).some((c) => c.dirty || c.commit === null);

export const commitsOf = (info: CheckoutInfo): Record<string, string> | undefined =>
  info.repositories
    ? Object.fromEntries(Object.entries(info.repositories).map(([name, c]) => [name, c.commit ?? '']))
    : undefined;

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
