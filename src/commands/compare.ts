import { realpathSync } from 'node:fs';
import path from 'node:path';
import type { Command, Context } from './command.ts';
import { announceFromOf, checkoutOf, manifestOf, parallelOf, said } from './command.ts';
import { many, one, type Args } from '../args.ts';
import {
  compare as compareSides,
  gateAnswer,
  type CompareOptions,
  type Comparison,
  type GateLink,
} from '../compare/index.ts';
import { errorText, RehearseError, usage } from '../errors.ts';
import { topOf } from '../git/index.ts';
import type { Manifest } from '../manifest/index.ts';
import { refsOf } from '../repositories/index.ts';
import type { ScenarioRef } from '../scenarios/index.ts';
import { VERSION } from '../version.ts';

const VERDICT_WORDS = {
  fails: 'fails on the head',
  new: 'new',
  unsaid: 'changed without saying so',
  said: 'changed and said so',
  same: 'as on the base',
} as const;

export function comparisonText(c: Comparison): string {
  const lines = [c.line];
  if (!c.base.ok) return `${lines.join('\n')}\n`;
  for (const verdict of ['unsaid', 'fails', 'said', 'new'] as const) {
    const these = c.scenarios.filter((s) => s.verdict === verdict);
    if (!these.length) continue;
    lines.push('', `${VERDICT_WORDS[verdict]}:`);
    for (const s of these) {
      const where = `${s.scenario.file}${s.scenario.line ? `:${s.scenario.line}` : ''}`;
      lines.push(
        `  ${s.scenario.name}  (${where})${s.said === 'announced' && s.why ? ` — announced: ${s.why}` : s.said === 'edited' ? ' — its definition was edited' : s.verdict === 'unsaid' && s.edited ? ' — its definition was edited too, but it is a contract: announce what changed' : ''}`,
      );
      for (const d of s.differences.slice(0, 4))
        lines.push(`    ${d.path}: ${d.base} → ${d.head}${d.count > 1 ? `  (${d.count} places)` : ''}`);
      if (s.differences.length > 4) lines.push(`    … ${s.differences.length - 4} more`);
      if (verdict === 'fails') {
        if (s.failsOnBase) lines.push("    fails on the base too: not this change's doing");
        for (const f of s.failures.slice(0, 4))
          lines.push(
            `    ${f.line ? `line ${f.line}: ` : f.step ? `step ${f.step}: ` : ''}${f.text} · expected ${f.expected ?? '—'}, got ${f.got ?? '—'}`,
          );
      }
    }
  }
  if (c.byChange.length) {
    lines.push('', 'unannounced, by what changed:');
    for (const b of c.byChange)
      lines.push(`  ${b.path} — in ${b.scenarios.length} scenario${b.scenarios.length === 1 ? '' : 's'}`);
  }
  if (c.gone.length)
    lines.push(
      '',
      'gone from the head:',
      ...c.gone.map(
        (g) => `  ${g.name}  (${g.file})${g.contract ? ' — a contract: announce it if it was meant' : ''}`,
      ),
    );
  if (c.notRun.length)
    lines.push(
      '',
      'not run:',
      ...c.notRun.map((n) => `  ${n.scenario.name} on the ${n.side} (${n.step}): ${n.says}`),
    );
  if (c.announcedUnchanged.length)
    lines.push(
      '',
      'announced, but as on the base:',
      ...c.announcedUnchanged.map((a) => `  ${a.scenario} — ${a.why}`),
    );
  if (c.refused.length)
    lines.push(
      '',
      'not read:',
      ...c.refused.map((r) => `  ${r.file}${r.line ? `:${r.line}` : ''} (${r.side}): ${r.says}`),
    );
  const aside = c.scenarios.reduce(
    (n, s) => n + Object.values(s.setAside).reduce((a, b) => a + (b ?? 0), 0),
    0,
  );
  if (aside)
    lines.push(
      '',
      `${aside} ${aside === 1 ? 'id, time or opaque value was' : 'ids, times and opaque values were'} set aside before comparing.`,
    );
  if (c.standins.length)
    lines.push(
      `Stand-ins: ${c.standins.map((s) => `${s.name}${s.real ? ' (real)' : ` (${s.fidelity}, for ${s.replaces})`}`).join(', ')}.`,
    );
  if (c.base.cached)
    lines.push(
      `${c.base.cached} base observation${c.base.cached === 1 ? '' : 's'} came from the cache (${c.base.checkout.commit?.slice(0, 12)}).`,
    );
  return `${lines.join('\n')}\n`;
}

export function compareOptionsOf(args: Args, ctx: Context, repo: string): CompareOptions {
  const announce = one(args, 'announce');
  const parallel = parallelOf(args);
  return {
    repo,
    cwd: ctx.cwd,
    head: one(args, 'head'),
    base: one(args, 'base'),
    headRepositories: refsOf(many(args, 'head-repository'), 'head-repository'),
    baseRepositories: refsOf(many(args, 'base-repository'), 'base-repository'),
    ids: args.positional,
    affected: args.flags.has('affected'),
    announce: announce ? path.resolve(ctx.cwd, announce) : null,
    announceFrom: announceFromOf(args),
    said: many(args, 'said'),
    fresh: args.flags.has('fresh'),
    world: one(args, 'world'),
    as: one(args, 'as'),
    real: new Set(many(args, 'real')),
    progress: ctx.progress,
    parallel,
  };
}

const PREVIEW_LIMIT = 2_000;

function linksOf(args: Args, env: NodeJS.ProcessEnv): GateLink[] {
  const preview = one(args, 'preview');
  if (preview !== null && (!/^https?:\/\//.test(preview) || preview.length > PREVIEW_LIMIT))
    throw usage(
      `--preview takes the preview's address, starting with http:// or https://, at most ${PREVIEW_LIMIT} characters, not “${preview.slice(0, 80)}”.`,
    );
  const run =
    env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID
      ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`
      : null;
  return [
    ...(preview ? [{ title: 'Stage preview', url: preview, kind: 'preview' }] : []),
    ...(run ? [{ title: 'The CI run', url: run, kind: 'run' }] : []),
  ];
}

const real = (at: string) => {
  try {
    return realpathSync(at);
  } catch {
    return path.resolve(at);
  }
};

function fileInTheRepository(m: Manifest, c: Comparison): (s: ScenarioRef) => string | null {
  const head = real(c.head.checkout.path);
  const manifest = real(m.dir);
  const roots = { checkout: real(topOf(head) ?? head), manifest: real(topOf(manifest) ?? manifest) };
  return (s) => {
    const from = s.from === 'manifest' ? 'manifest' : 'checkout';
    const file = path.relative(
      roots[from],
      real(path.resolve(from === 'manifest' ? manifest : head, s.file)),
    );
    return file === '' || file.startsWith('..') || path.isAbsolute(file)
      ? null
      : file.split(path.sep).join('/');
  };
}

const cantCompare = (error: unknown): RehearseError =>
  error instanceof RehearseError
    ? new RehearseError(error.code, error.says, {
        ...(error.file !== undefined && { file: error.file }),
        ...(error.line !== undefined && { line: error.line }),
        exit: 2,
      })
    : new RehearseError('crashed', errorText(error), { exit: 2 });

async function gated(args: Args, ctx: Context) {
  try {
    const links = linksOf(args, ctx.env);
    const m = manifestOf(ctx);
    const c = await compareSides(m, compareOptionsOf(args, ctx, checkoutOf(m, null, ctx.cwd)));
    const answer = gateAnswer(c, { fileOf: fileInTheRepository(m, c), links, version: VERSION });
    return said(answer, `${JSON.stringify(answer)}\n`, !c.base.ok ? 2 : answer.ok ? 0 : 1);
  } catch (error) {
    throw cantCompare(error);
  }
}

export const compare: Command = {
  name: 'compare',
  summary: 'Runs scenarios on the base and on the head, compares them, and sorts each into a verdict.',
  usage:
    "rehearse compare [<scenario>…] [--affected] [--base <ref|checkout>] [--head <ref|checkout>] [--base-repository <name=ref|folder>]… [--head-repository <name=ref|folder>]… [--announce <file>] [--announce-from changesets] [--said <scenario>]… [--world <name>] [--as <person>] [--real <stand-in>]… [--fresh] [--parallel <n>] [--gate [--preview <url>]] [--json]\n\nThe base defaults to the manifest's base branch; the head to this checkout as it is now.\nAnother repository runs at its own base on both sides, unless --base-repository or --head-repository names it: --head-repository api=feature-x.\nScenario ids may be globs: 'apps/api/**'. It exits 0 when nothing fails on the head or changed without saying so.\n--gate prints the gate answer instead, one JSON object a pull request report reads, with --preview as its stage preview link;\nit exits 0 when ok, 1 when not, and 2 when it can't compare, the base not coming up included.",
  spec: {
    valued: [
      'base',
      'head',
      'base-repository',
      'head-repository',
      'announce',
      'announce-from',
      'said',
      'world',
      'as',
      'real',
      'parallel',
      'preview',
    ],
    bare: ['affected', 'fresh', 'gate'],
  },
  async run(args, ctx) {
    const gate = args.flags.has('gate');
    if (!gate && one(args, 'preview') !== null)
      throw usage('--preview needs --gate: only the gate answer links it.');
    if (gate) return gated(args, ctx);
    const m = manifestOf(ctx);
    const c = await compareSides(m, compareOptionsOf(args, ctx, checkoutOf(m, null, ctx.cwd)));
    return said(c, comparisonText(c), c.ok ? 0 : 1);
  },
};
