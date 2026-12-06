import { RehearseError } from '../errors.ts';
import { sh, tail } from '../exec.ts';
import type { Manifest, Person, Real } from '../manifest/index.ts';

export const NOBODY = 'nobody';
export const NO_ONE = 'a token for no one';
const THE_SERVICES_ADDRESS = 'api';
const WHOEVER_RUNS_REHEARSE = 'you';
export const NAMES_A_PERSON_CANT_TAKE = new Set([
  WHOEVER_RUNS_REHEARSE,
  NOBODY,
  NO_ONE,
  THE_SERVICES_ADDRESS,
]);

const NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/;
export const isVariableName = (v: string): boolean => NAME.test(v);

export interface AboutOut {
  real: Real;
  default: boolean;
  describe: string | null;
  signedIn: boolean;
}

type InTheSignInShape = Record<string, { token: string; [field: string]: string }>;

export interface PeopleOut {
  v: 1;
  people: InTheSignInShape;
  variables: Record<string, string>;
  about: Record<string, AboutOut>;
  signedIn: boolean;
  said: string | null;
}

export interface SignedIn {
  tokens: Record<string, string>;
  fields: Record<string, Record<string, string>>;
  variables: Record<string, string>;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const scalar = (v: unknown): string | null =>
  typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : null;

export function signedInFrom(stdout: string): SignedIn | null {
  let raw: unknown;
  try {
    raw = JSON.parse(stdout.trim());
  } catch {
    return null;
  }
  if (!isRecord(raw) || !isRecord(raw.people)) return null;
  const out: SignedIn = { tokens: {}, fields: {}, variables: {} };
  for (const [name, said] of Object.entries(raw.people)) {
    if (!isVariableName(name) || NAMES_A_PERSON_CANT_TAKE.has(name)) continue;
    const token = isRecord(said) ? scalar(said.token) : scalar(said);
    if (!token) continue;
    out.tokens[name] = token;
    out.fields[name] = {};
    if (isRecord(said))
      for (const [key, value] of Object.entries(said)) {
        const v = scalar(value);
        if (key === 'token' || v === null || !isVariableName(key)) continue;
        out.fields[name][key] = v;
        out.variables[`${name}_${key}`] = v;
      }
  }
  if (isRecord(raw.variables))
    for (const [key, value] of Object.entries(raw.variables)) {
      const v = scalar(value);
      if (v !== null && isVariableName(key) && !NAMES_A_PERSON_CANT_TAKE.has(key)) out.variables[key] = v;
    }
  return out;
}

export interface SignInPlace {
  cwd: string;
  env: Record<string, string>;
  fill(text: string): string;
}

export const tokenInTheEnvironment = (p: Person): string | undefined =>
  (p.token && 'env' in p.token && process.env[p.token.env]) || undefined;

export const tokensInTheEnvironment = (m: Manifest): Record<string, string> =>
  Object.fromEntries(
    Object.values(m.people).flatMap((p) => {
      const token = tokenInTheEnvironment(p);
      return token ? [[p.name, token]] : [];
    }),
  );

export async function signIn(m: Manifest, place: SignInPlace): Promise<SignedIn> {
  const out: SignedIn = { tokens: {}, fields: {}, variables: {} };
  if (m.signIn) {
    const command = place.fill(m.signIn.command);
    const ran = await sh(command, {
      cwd: m.signIn.cwd ? `${place.cwd}/${m.signIn.cwd}` : place.cwd,
      env: place.env,
      timeoutMs: 30_000,
    });
    if (ran.code !== 0) {
      const tokensOnStdout = signedInFrom(ran.stdout)?.tokens ?? {};
      const said = scrub(tail(ran.stderr), tokensOnStdout);
      throw new RehearseError(
        'sign_in',
        `The sign-in \`${m.signIn.command}\` failed (exit ${ran.code})${said ? `: ${said}` : '.'}`,
      );
    }
    const read = signedInFrom(ran.stdout);
    if (!read)
      throw new RehearseError(
        'sign_in',
        `The sign-in \`${m.signIn.command}\` didn't print its people as JSON: {"people": {"name": "token"}}.`,
      );
    Object.assign(out.tokens, read.tokens);
    Object.assign(out.fields, read.fields);
    Object.assign(out.variables, read.variables);
  }
  for (const p of Object.values(m.people)) {
    if (out.tokens[p.name] || !p.token) continue;
    if ('env' in p.token) {
      const v = tokenInTheEnvironment(p);
      if (v) out.tokens[p.name] = v;
      continue;
    }
    const ran = await sh(place.fill(p.token.command), { cwd: place.cwd, env: place.env, timeoutMs: 30_000 });
    if (ran.code !== 0)
      throw new RehearseError(
        'sign_in',
        `${p.name}'s token command failed${ran.stderr ? `: ${tail(ran.stderr)}` : '.'}`,
      );
    const token = ran.stdout.trim();
    if (token) out.tokens[p.name] = token;
  }
  return out;
}

export function peopleOut(
  m: Manifest,
  signed: SignedIn | null,
  withTokens: boolean,
  said: string | null,
): PeopleOut {
  const people: PeopleOut['people'] = {};
  const about: Record<string, AboutOut> = {};
  const describe = (name: string, p: Person | null) => {
    about[name] = {
      real: p?.real ?? 'local',
      default: m.defaults.person === name || (p?.default ?? false),
      describe: p?.describe ?? null,
      signedIn: signed?.tokens[name] !== undefined,
    };
  };
  for (const p of Object.values(m.people)) describe(p.name, p);
  for (const [name, token] of Object.entries(signed?.tokens ?? {})) {
    if (!(name in about)) describe(name, null);
    if (withTokens) people[name] = { ...signed!.fields[name], token };
  }
  return {
    v: 1,
    people,
    variables: signed?.variables ?? {},
    about,
    signedIn: signed !== null && Object.keys(signed.tokens).length > 0,
    said,
  };
}

export function scrub(text: string, tokens: Readonly<Record<string, string>>): string {
  let out = text;
  const longestFirst = Object.entries(tokens).sort(([, a], [, b]) => b.length - a.length);
  for (const [name, token] of longestFirst) if (token.length >= 6) out = out.split(token).join(`{{${name}}}`);
  return out;
}

export function scrubDeep<T>(value: T, tokens: Readonly<Record<string, string>>): T {
  if (Object.keys(tokens).length === 0) return value;
  const walk = (v: unknown): unknown =>
    typeof v === 'string'
      ? scrub(v, tokens)
      : Array.isArray(v)
        ? v.map(walk)
        : v && typeof v === 'object'
          ? Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, walk(x)]))
          : v;
  return walk(value) as T;
}
