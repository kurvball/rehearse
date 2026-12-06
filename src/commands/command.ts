import path from 'node:path';
import { one, type Args, type ArgSpec } from '../args.ts';
import { findManifest, loadManifest, type Manifest } from '../manifest/index.ts';
import { topOf } from '../git/index.ts';
import { RehearseError, usage } from '../errors.ts';
import { existsSync, statSync } from 'node:fs';

export interface Context {
  cwd: string;
  env: NodeJS.ProcessEnv;
  manifest: string | null;
  json: boolean;
  progress(line: string): void;
}

export interface Said {
  json: unknown;
  text: string;
  code: number;
  refused?: boolean;
}

export interface Steps {
  verbs: readonly string[];
  flags: Readonly<Record<string, readonly string[]>>;
  words: Readonly<Record<string, string | null>>;
}

export interface Command {
  name: string;
  summary: string;
  usage: string;
  spec: ArgSpec;
  steps?: Steps;
  ownGrammar?: boolean;
  run(args: Args, ctx: Context): Promise<Said>;
}

export const GLOBAL_VALUED = ['manifest'] as const;
export const GLOBAL_BARE = ['json', 'help'] as const;

export const said = (json: unknown, text: string, code = 0): Said => ({ json, text, code });

export function manifestOf(ctx: Context): Manifest {
  return loadManifest(findManifest(ctx.cwd, ctx.manifest, ctx.env));
}

export function checkoutOf(m: Manifest, given: string | null, cwd: string): string {
  if (given) {
    const dir = path.resolve(cwd, given);
    if (!existsSync(dir) || !statSync(dir).isDirectory())
      throw new RehearseError('no_checkout', `There is no checkout at ${dir}.`);
    return dir;
  }
  if (m.checkout) {
    if (!existsSync(m.checkout))
      throw new RehearseError(
        'no_checkout',
        `The manifest's checkout ${m.checkout} isn't there. Name one with --on.`,
      );
    return m.checkout;
  }
  return topOf(m.dir) ?? m.dir;
}

export function columns(rows: readonly (readonly [string, string])[], indent = '  '): string {
  const width = Math.min(32, Math.max(0, ...rows.map(([a]) => a.length)));
  return rows.map(([a, b]) => `${indent}${a.padEnd(width)}  ${b}`.trimEnd()).join('\n');
}

export function parallelOf(args: Args): number {
  const given = one(args, 'parallel');
  if (given === null) return 1;
  if (!/^[1-9]\d*$/.test(given)) throw usage(`--parallel takes a whole number, 1 or more, not “${given}”.`);
  return Number(given);
}

export function announceFromOf(args: Args): 'changesets' | null {
  const given = one(args, 'announce-from');
  if (given === null) return null;
  if (given !== 'changesets') throw usage(`--announce-from takes changesets, not “${given}”.`);
  return given;
}
