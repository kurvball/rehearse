// @ts-check
import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import starlightLlmsTxt from 'starlight-llms-txt';
import kurvballTheme from '@kurvball/starlight-theme';
import manifest from '../package.json' with { type: 'json' };

// DOCS_SITE and DOCS_BASE come from the Release workflow's Pages job. Without them the site builds for its home,
// https://rehearse.kurvball.ca, served at the root. scripts/build.mjs moves the built links under DOCS_BASE when a
// site is served under a path.
const site = process.env.DOCS_SITE || 'https://rehearse.kurvball.ca';
const base = (process.env.DOCS_BASE || '').replace(/\/+$/, '');

// The sidebar of every Kurvball docs site: five groups, each answering one question a reader brings, in this order.
const sidebar = [
  {
    label: 'Start',
    items: [
      { label: 'Overview', link: '/' },
      { label: 'Get started', link: '/get-started/' },
      {
        label: 'Tutorial',
        items: [{ label: '1. Compare a change', link: '/tutorial/1-compare/' }],
      },
    ],
  },
  {
    label: 'Learn',
    items: [
      {
        label: 'Concepts',
        items: [
          { label: 'Services, people, worlds, stand-ins', link: '/concepts/blocks/' },
          { label: 'Scenarios and kinds', link: '/concepts/scenarios/' },
          { label: 'Comparing', link: '/concepts/comparing/' },
          { label: 'The stage', link: '/concepts/stage/' },
          { label: 'What a change reaches', link: '/concepts/affected/' },
        ],
      },
    ],
  },
  {
    label: 'Do',
    items: [
      {
        label: 'Guides',
        items: [
          { label: 'Write piece scenarios', link: '/guides/pieces/' },
          { label: 'Write flows', link: '/guides/flows/' },
          { label: 'Write calls', link: '/guides/calls/' },
          { label: 'Write file scenarios', link: '/guides/files/' },
          { label: 'Announce a change', link: '/guides/announce/' },
          { label: 'Rehearse at a gate', link: '/guides/gates/' },
          { label: 'Rehearse for agents', link: '/guides/agents/' },
          { label: 'Adopt Rehearse', link: '/guides/adopt/' },
          { label: 'With Ashlar or an import graph', link: '/guides/ashlar/' },
        ],
      },
      {
        label: 'Recipes',
        items: [
          { label: 'Fail CI on a slip', link: '/recipes/ci-gate/' },
          { label: 'Announce a change in a PR', link: '/recipes/announce-in-a-pr/' },
          { label: 'Try a scenario from a PR', link: '/recipes/open-from-a-pr/' },
          { label: 'Set aside a field', link: '/recipes/set-aside-a-field/' },
          { label: 'Protect a command’s JSON', link: '/recipes/json-contract/' },
        ],
      },
      {
        label: 'Examples',
        items: [{ label: 'Kurvball', link: '/examples/kurvball/' }],
      },
    ],
  },
  {
    label: 'Look up',
    items: [
      {
        label: 'Reference',
        items: [
          { label: 'CLI', link: '/reference/cli/' },
          { label: 'rehearse.yaml', link: '/reference/manifest/' },
          { label: 'Scenario files', link: '/reference/scenario-files/' },
          { label: 'JSON contract', link: '/reference/json/' },
          { label: 'The changeset as intent', link: '/reference/changesets/' },
          { label: 'MCP and skills', link: '/reference/mcp/' },
          { label: 'Versions and releases', link: '/reference/versioning/' },
        ],
      },
      { label: 'Upgrade guides', link: '/upgrade/' },
      { label: 'Changelog', link: '/changelog/' },
    ],
  },
  {
    label: 'For agents',
    items: [{ label: 'Agent skill', link: '/agent-skill/' }],
  },
];

// llms.txt links every page, grouped as the sidebar is, with the description its frontmatter gives.
const pages = new URL('./src/content/docs/', import.meta.url);
const descriptionOf = (link) => {
  const slug = link.replace(/^\/|\/$/g, '') || 'index';
  const file = ['.mdx', '.md'].map((ext) => new URL(`${slug}${ext}`, pages)).find((f) => existsSync(f));
  const front = file ? /^---\n([\s\S]*?)\n---/.exec(readFileSync(file, 'utf8'))?.[1] : undefined;
  return front ? /^description: (.+)$/m.exec(front)?.[1]?.replace(/^(['"])(.*)\1$/, '$2') : undefined;
};
const absolute = (link) => new URL(`${base}${link}`, site).href;
const listed = (items, depth) =>
  items.flatMap((item) =>
    'link' in item
      ? [
          `${'  '.repeat(depth)}- [${item.label}](${absolute(item.link)})${descriptionOf(item.link) ? `: ${descriptionOf(item.link)}` : ''}`,
        ]
      : [`${'  '.repeat(depth)}- ${item.label}`, ...listed(item.items, depth + 1)],
  );
const details = [
  "Rehearse is a command-line tool and SDK (`@kurvball/rehearse`, command `rehearse`). Every command takes `--json` and prints one object a schema in `schema/v1/` describes. Every page of the docs, grouped as the site's sidebar groups them:",
  ...sidebar.map((group) => [`**${group.label}**`, '', ...listed(group.items, 0)].join('\n')),
].join('\n\n');

export default defineConfig({
  site,
  ...(base && { base }),
  integrations: [
    starlight({
      title: 'Rehearse',
      description: 'Rehearse a change before it ships.',
      disable404Route: true,
      lastUpdated: false,
      editLink: { baseUrl: 'https://github.com/kurvball/rehearse/edit/main/docs/' },
      social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/kurvball/rehearse' }],
      plugins: [
        kurvballTheme({ project: 'rehearse', version: manifest.version }),
        starlightLlmsTxt({
          description:
            'Rehearse a change before it ships: bring the product up, sign in as named people, start from named worlds, and compare any scenario on the base and on the head.',
          details,
          promote: [
            'index*',
            'get-started*',
            'tutorial/**',
            'concepts/**',
            'guides/**',
            'recipes/**',
            'examples/**',
            'reference/**',
            'upgrade/**',
            'agent-skill*',
          ],
          demote: ['changelog*', '404*'],
          exclude: ['changelog*', '404*'],
        }),
      ],
      sidebar,
    }),
  ],
});
