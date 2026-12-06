import { stringify } from 'yaml';
import type { Command, Context } from './command.ts';
import { checkoutOf, manifestOf, said } from './command.ts';
import { compare, compareOptionsOf } from './compare.ts';
import { many, one, type Args } from '../args.ts';
import {
  announcedBy,
  compare as compareSides,
  type Announced,
  type Compared,
  type Difference,
} from '../compare/index.ts';
import { RehearseError, usage } from '../errors.ts';
import { locate, topOf, type Tree } from '../git/index.ts';
import type { Manifest } from '../manifest/index.ts';

export interface Announcement {
  v: 1;
  changes: { scenario: string; why: string }[];
}

const FORMATS = ['yaml', 'changeset'] as const;
type Format = (typeof FORMATS)[number];

export const NOT_COMPARED = 'not_compared';

const ONLY_FOR_A_GATE: readonly string[] = ['gate', 'preview'];

const ONLY_WITH_A_DRAFT = {
  bare: ['affected', 'fresh'],
  valued: ['base-repository', 'head-repository', 'world', 'as', 'real', 'parallel'],
} as const;

function formatOf(args: Args): Format {
  const given = one(args, 'format') ?? 'yaml';
  if (!(FORMATS as readonly string[]).includes(given))
    throw usage(`--format takes ${FORMATS.join(' or ')}, not “${given}”.`);
  return given as Format;
}

const inWords = (items: readonly string[]) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

function refuseWhatOnlyADraftTakes(args: Args): void {
  const given = [
    ...(args.positional.length ? ['Scenario ids'] : []),
    ...ONLY_WITH_A_DRAFT.valued.filter((f) => many(args, f).length > 0).map((f) => `--${f}`),
    ...ONLY_WITH_A_DRAFT.bare.filter((f) => args.flags.has(f)).map((f) => `--${f}`),
  ];
  if (given.length)
    throw usage(`${inWords(given)} ${given.length === 1 ? 'needs' : 'need'} --draft: only a draft compares.`);
}

export const oneLine = (d: Difference): string =>
  `${d.path}: ${d.base} → ${d.head}`.replace(/\s*\n\s*/g, ' ');

const proposalOf = (s: Compared) => ({ scenario: s.scenario.id, why: oneLine(s.differences[0]!) });

async function drafted(m: Manifest, args: Args, ctx: Context): Promise<Announcement['changes']> {
  const c = await compareSides(m, compareOptionsOf(args, ctx, checkoutOf(m, null, ctx.cwd)));
  if (!c.base.ok) throw new RehearseError(NOT_COMPARED, c.line);
  if (!c.head.ok)
    throw new RehearseError(NOT_COMPARED, `The head didn't come up (${c.head.step}): ${c.head.says}`);
  return c.scenarios.filter((s) => s.verdict === 'unsaid').map(proposalOf);
}

function announcedNow(m: Manifest, args: Args, ctx: Context): Announcement['changes'] {
  const o = compareOptionsOf(args, ctx, checkoutOf(m, null, ctx.cwd));
  const sides = () => {
    const head: Tree = o.head ? locate(o.repo, o.head, ctx.cwd) : { folder: topOf(o.repo) ?? o.repo };
    const base = locate('folder' in head ? head.folder : head.repo, o.base ?? m.base, ctx.cwd);
    return { base, head };
  };
  return announcedBy(m, o, sides).map(({ scenario, why }: Announced) => ({ scenario, why }));
}

export function announcementText(a: Announcement, format: Format): string {
  if (format === 'changeset')
    return ['```announce', ...a.changes.map((c) => `rehearse: ${c.scenario} — ${c.why}`), '```', ''].join(
      '\n',
    );
  return stringify({ changes: a.changes }, { lineWidth: 0 });
}

export const announce: Command = {
  name: 'announce',
  summary:
    'Prints what the change announces, or, with --draft, proposes an announcement for each scenario that changed without saying so.',
  usage: `rehearse announce [<scenario>…] [--draft] [--affected] [--base <ref|checkout>] [--head <ref|checkout>] [--base-repository <name=ref|folder>]… [--head-repository <name=ref|folder>]… [--announce <file>] [--announce-from changesets] [--said <scenario>]… [--world <name>] [--as <person>] [--real <stand-in>]… [--fresh] [--parallel <n>] [--format yaml|changeset] [--json]

Without --draft it reads what rehearse compare would read: the announcement file, each --said, and with
--announce-from changesets the changesets the change adds. With --draft it compares as rehearse compare does, and
proposes one entry per scenario that changed without saying so, its why the first thing that changed: rewrite it.
--format changeset prints an announce block for a changeset instead of YAML. It writes no file.`,
  spec: {
    valued: [...compare.spec.valued.filter((f) => !ONLY_FOR_A_GATE.includes(f)), 'format'],
    bare: [...compare.spec.bare.filter((f) => !ONLY_FOR_A_GATE.includes(f)), 'draft'],
  },
  async run(args, ctx) {
    const format = formatOf(args);
    const draft = args.flags.has('draft');
    if (!draft) refuseWhatOnlyADraftTakes(args);
    const m = manifestOf(ctx);
    const changes = draft ? await drafted(m, args, ctx) : announcedNow(m, args, ctx);
    const out: Announcement = { v: 1, changes };
    return said(out, announcementText(out, format));
  },
};
