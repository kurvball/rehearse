export interface RawManifest {
  version?: 1;
  base?: string;
  checkout?: string;
  prepare?: string;
  seed?: boolean;
  overlay?: { from: string; to: string }[];
  services?: Record<string, RawService>;
  signIn?: string | { command: string; service?: string; cwd?: string };
  people?: Record<string, RawPerson>;
  worlds?: Record<string, RawWorld>;
  standins?: Record<string, RawStandin>;
  scenarios?: {
    pieces?: RawPaths | ({ paths: RawPaths } & PieceSettings);
    flows?: RawPaths | { paths: RawPaths; service?: string };
    calls?: RawPaths | ({ paths: RawPaths } & CallSettings);
    files?: RawPaths | { paths: RawPaths };
  };
  defaults?: { service?: string; world?: string; person?: string };
  setAside?: SetAsideRules;
  affected?: { graph?: string; inert?: string[] };
  budget?: { services?: number; checkouts?: number };
  keys?: Record<string, RawKey>;
  repositories?: Record<string, RawRepository>;
  inbox?: Record<string, never>;
}

export interface RawRepository {
  from: string;
  base?: string;
  prepare?: string;
}

export interface Repository {
  name: string;
  from: string;
  base: string | null;
  prepare: string | null;
}

export type RawKey = string | null | { from?: string; find?: string };

export interface Key {
  name: string;
  from: string | null;
  find: string | null;
}

export type Env = Record<string, string | number | boolean>;

export type RawReady = string | { http?: string; command?: string; log?: string };

export interface RawService {
  describe?: string;
  up: string;
  cwd?: string;
  port?: number | 'auto';
  url?: string;
  ready?: RawReady;
  timeout?: number;
  down?: string;
  env?: Env;
  isolate?: { env: string };
  drive?: string;
  attach?: Attach;
  keys?: Record<string, string>;
  repository?: string;
}

type Attach = 'cdp';

export type Ready = { http: string } | { command: string } | { log: string } | null;

export interface Service {
  name: string;
  describe: string | null;
  up: string;
  cwd: string | null;
  port: number | 'auto' | null;
  url: string | null;
  ready: Ready;
  timeoutMs: number;
  down: string | null;
  env: Record<string, string>;
  isolate: { env: string } | null;
  drive: string | null;
  attach: Attach | null;
  keys: Record<string, string>;
  repository: string | null;
}

export type Real = 'local' | 'stand-in' | 'real';

export interface Step {
  click?: string;
  type?: string;
  key?: string;
  snapshot?: string;
  fill?: string;
  with?: string;
  literal?: boolean;
  role?: string;
}

export interface RawPerson {
  describe?: string;
  real?: Real;
  default?: boolean;
  token?: { command?: string; env?: string };
  browser?: {
    headers?: Record<string, string>;
    storage?: Record<string, string>;
    cookies?: { name: string; value: string; path?: string }[];
    steps?: Step[];
  };
}

export interface Person {
  name: string;
  describe: string | null;
  real: Real;
  default: boolean;
  token: { command: string } | { env: string } | null;
  browser: NonNullable<RawPerson['browser']> | null;
}

export interface RawWorld {
  describe?: string;
  extends?: string;
  add?: string;
  before?: string;
  default?: boolean;
}

export interface World {
  name: string;
  describe: string | null;
  extends: string | null;
  add: string | null;
  before: string | null;
  default: boolean;
}

export type Fidelity = 'fake' | 'recorded' | 'local';

export interface RawStandin {
  replaces: string;
  by?: string;
  fidelity?: Fidelity;
  services?: string[];
  env?: Env;
  real?: { env?: Env };
}

export interface Standin {
  name: string;
  replaces: string;
  by: string | null;
  fidelity: Fidelity;
  services: string[] | null;
  env: Record<string, string>;
  real: { env: Record<string, string> } | null;
}

export type RawPaths = (string | { path: string; covers?: string[] })[];

export interface PathEntry {
  glob: string;
  from: 'manifest' | 'checkout';
  covers: string[];
}

export interface PieceSettings {
  preview?: string;
  styles?: string;
  config?: string;
  schemes?: ('light' | 'dark')[];
  compare?: ('tree' | 'errors' | 'violations' | 'screenshot')[];
  viewport?: { width: number; height: number };
}

export interface CallSettings {
  service?: string;
  variables?: Record<string, string>;
  unordered?: boolean;
}

export interface SetAsideRules {
  keys?: string[];
  values?: string[];
  keep?: string[];
}

export const KINDS = ['piece', 'flow', 'call', 'file'] as const;
export type Kind = (typeof KINDS)[number];

export const KIND_BLOCK: Readonly<Record<Kind, 'pieces' | 'flows' | 'calls' | 'files'>> = {
  piece: 'pieces',
  flow: 'flows',
  call: 'calls',
  file: 'files',
};

export interface Scenarios {
  pieces: { paths: PathEntry[] } & PieceSettings;
  flows: { paths: PathEntry[]; service?: string };
  calls: { paths: PathEntry[] } & CallSettings;
  files: { paths: PathEntry[] };
}

export interface Manifest {
  file: string;
  dir: string;
  raw: RawManifest;
  base: string;
  checkout: string | null;
  prepare: string | null;
  seed: boolean;
  overlay: { from: string; to: string }[];
  services: Record<string, Service>;
  signIn: { command: string; service: string | null; cwd: string | null } | null;
  people: Record<string, Person>;
  worlds: Record<string, World>;
  standins: Record<string, Standin>;
  scenarios: Scenarios;
  defaults: { service: string | null; world: string | null; person: string | null };
  setAside: Required<SetAsideRules>;
  affected: { graph: string | null; inert: string[] };
  budget: { services: number; checkouts: number };
  keys: Record<string, Key>;
  repositories: Record<string, Repository>;
  inbox: boolean;
  lineOf(at: readonly string[], key?: string): number | undefined;
}
