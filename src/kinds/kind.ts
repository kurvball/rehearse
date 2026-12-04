import type { AsideCounts as Counts, Difference, Rules } from '../compare/index.ts';
import type { Kind, Manifest } from '../manifest/index.ts';
import type { Scenario } from '../scenarios/index.ts';
import type { Running } from '../services/index.ts';

export interface Failure {
  line?: number;
  step?: number;
  text: string;
  expected: string | null;
  got: string | null;
}

export interface Artifact {
  kind: string;
  path: string;
  label?: string;
}

export interface Broke {
  step: string;
  says: string;
}

export interface Ran {
  ok: boolean;
  failures: Failure[];
  observed: Record<string, unknown> | null;
  artifacts: Artifact[];
  broke: Broke | null;
}

export interface StandinUse {
  name: string;
  replaces: string;
  by: string | null;
  fidelity: string;
  real: boolean;
}

export interface SignedInAgain {
  tokens: Record<string, string>;
  variables: Record<string, string>;
}

export interface RunContext {
  manifest: Manifest;
  checkout: string;
  world: string | null;
  as: string | null;
  tokens: Record<string, string>;
  variables: Record<string, string>;
  running: Running[];
  broughtUpAndUnused: ReadonlySet<string>;
  signInAgain(): Promise<SignedInAgain>;
  keep: string;
  progress(line: string): void;
}

export interface KindRunner {
  kind: Kind;
  version: string;
  services(s: Scenario, m: Manifest): string[];
  run(scenarios: readonly Scenario[], ctx: RunContext): Promise<Map<string, Ran>>;
  compare(
    base: Record<string, unknown>,
    head: Record<string, unknown>,
    rules: Rules,
    counts: Counts,
    s: Scenario,
    m: Manifest,
  ): Difference[];
  unordered?(s: Scenario, m: Manifest): boolean;
}

const runners = new Map<Kind, KindRunner>();

export function registerRunner(r: KindRunner): void {
  runners.set(r.kind, r);
}

export async function loadKinds(): Promise<void> {
  await import('./all.ts');
}

export async function runnerOf(kind: Kind): Promise<KindRunner> {
  await loadKinds();
  const r = runners.get(kind);
  if (!r) throw new Error(`Rehearse has no runner for ${kind} scenarios.`);
  return r;
}

export const broken = (step: string, says: string): Ran => ({
  ok: false,
  failures: [],
  observed: null,
  artifacts: [],
  broke: { step, says },
});
