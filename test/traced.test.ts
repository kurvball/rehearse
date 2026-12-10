import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cli, gitIn, meets, scratch } from './helpers.ts';

const story = (component: string) =>
  `import { ${component} } from './${component}';\nexport default { component: ${component} };\nexport const Primary = {};\n`;

const contract = (name: string) =>
  `name: ${name}\ncovers: ['src/${name}.ts']\nrun: echo ${name} > {{output}}/${name}.txt\noutput: { file: ${name}.txt, layout: lines }\n`;

const GRAPH: Record<string, string[]> = {
  'web/src/Button.tsx': ['web/src/Button.stories.tsx'],
  'web/src/Card.tsx': ['web/src/Card.stories.tsx'],
  'web/src/format.ts': ['web/src/Button.tsx', 'web/src/Button.stories.tsx'],
  'web/src/theme.ts': ['web/.storybook/preview.tsx'],
  'web/src/styles.css': [],
  'web/.storybook/preview.tsx': [],
  'web/vite.config.ts': [],
  'web/src/Button.stories.tsx': [],
  'web/src/Card.stories.tsx': [],
};

const BUTTON = 'web/src/Button.stories.tsx#Primary';
const CARD = 'web/src/Card.stories.tsx#Primary';

function shopWithStories(graph: Record<string, string[]> = GRAPH): string {
  const dir = scratch({
    'package.json': '{"name": "shop", "private": true}\n',
    'pnpm-workspace.yaml': "packages: ['web']\n",
    'web/package.json': '{"name": "@shop/web", "private": true}\n',
    'web/vite.config.ts': 'export default {};\n',
    'web/src/Button.tsx': 'export const Button = () => null;\n',
    'web/src/Card.tsx': 'export const Card = () => null;\n',
    'web/src/Button.stories.tsx': story('Button'),
    'web/src/Card.stories.tsx': story('Card'),
    'web/.storybook/preview.tsx': 'export const parameters = {};\n',
    'contracts/a.rehearse.yaml': contract('a'),
    'contracts/b.rehearse.yaml': contract('b'),
    'rehearse.yaml': [
      'scenarios:',
      "  pieces: { paths: ['web/src/**/*.stories.tsx'], preview: '.storybook/preview.tsx' }",
      "  files: ['contracts/*.rehearse.yaml']",
      'affected: { graph: node graph.mjs }',
      '',
    ].join('\n'),
    'graph.mjs': [
      "import { readFileSync } from 'node:fs';",
      "const table = JSON.parse(readFileSync('graph.json', 'utf8'));",
      "const files = process.argv.slice(2).filter((a) => a !== '--json');",
      'const dependents = {};',
      'const unknown = [];',
      'for (const f of files) if (f in table) dependents[f] = table[f]; else unknown.push(f);',
      'console.log(JSON.stringify({ v: 1, dependents, unknown }));',
      '',
    ].join('\n'),
  });
  writeFileSync(path.join(dir, 'graph.json'), JSON.stringify(graph));
  gitIn(dir, 'init', '-q', '-b', 'main');
  return dir;
}

interface Listed {
  scenarios: { id: string; reachedBy: string[] }[];
}

const reached = async (dir: string, ...files: string[]) => {
  const out = await cli(dir, 'list', '--affected', '--json', '--', ...files);
  meets('list', out.json);
  return (out.json as Listed).scenarios.map(({ id, reachedBy }) => ({ id, reachedBy }));
};

const ids = async (dir: string, ...files: string[]) => (await reached(dir, ...files)).map((s) => s.id);

describe('a story the import graph holds', () => {
  it('is reached by what it depends on, not by every file of its package', async () => {
    const dir = shopWithStories();
    expect(await reached(dir, 'web/src/Button.tsx')).toEqual([
      { id: BUTTON, reachedBy: ['it depends on web/src/Button.tsx, directly or not'] },
    ]);
    expect(await ids(dir, 'web/src/format.ts')).toEqual([BUTTON]);
    expect(await ids(dir, 'web/src/Card.tsx')).toEqual([CARD]);
  });

  it('is reached by every change to what frames it: the package root, the preview and what it imports', async () => {
    const dir = shopWithStories();
    for (const file of ['web/vite.config.ts', 'web/.storybook/preview.tsx', 'web/src/theme.ts'])
      expect(await ids(dir, file), file).toEqual([BUTTON, CARD]);
    const theme = await reached(dir, 'web/src/theme.ts');
    expect(theme[1]!.reachedBy).toEqual([
      'it is in @shop/web, whose stories web/src/theme.ts frames (through web/.storybook/preview.tsx)',
    ]);
  });

  it('is reached through a file at the package root that imports what changed', async () => {
    const dir = shopWithStories({ ...GRAPH, 'web/src/tokens.ts': ['web/tailwind.config.ts'] });
    expect(await ids(dir, 'web/src/tokens.ts')).toEqual([BUTTON, CARD]);
  });

  it('is reached by a file at the root when its package is the whole checkout', async () => {
    const dir = scratch({
      'package.json': '{"name": "shop", "private": true}\n',
      'vite.config.ts': 'export default {};\n',
      'src/Button.tsx': 'export const Button = () => null;\n',
      'src/Button.stories.tsx': story('Button'),
      'rehearse.yaml':
        "scenarios:\n  pieces: { paths: ['src/**/*.stories.tsx'] }\naffected: { graph: node graph.mjs }\n",
      'graph.mjs': `console.log(JSON.stringify({ v: 1, dependents: Object.fromEntries(process.argv.slice(2).filter((a) => a !== '--json').map((f) => [f, []])) }));\n`,
    });
    gitIn(dir, 'init', '-q', '-b', 'main');
    expect(await reached(dir, 'vite.config.ts')).toEqual([
      {
        id: 'src/Button.stories.tsx#Primary',
        reachedBy: ['it is in shop, whose stories vite.config.ts frames'],
      },
    ]);
    expect(await ids(dir, 'src/Button.tsx')).toEqual([]);
  });

  it('is reached by the styles a manifest names, as by the preview', async () => {
    const dir = shopWithStories();
    writeFileSync(
      path.join(dir, 'rehearse.yaml'),
      [
        'scenarios:',
        "  pieces: { paths: ['web/src/**/*.stories.tsx'], styles: src/styles.css }",
        'affected: { graph: node graph.mjs }',
        '',
      ].join('\n'),
    );
    writeFileSync(path.join(dir, 'web/src/styles.css'), 'body { margin: 0; }\n');
    expect(await ids(dir, 'web/src/styles.css')).toEqual([BUTTON, CARD]);
    expect(await ids(dir, 'web/.storybook/preview.tsx')).toEqual([]);
  });

  it('is still reached through its package by a file the graph doesn’t hold', async () => {
    const dir = shopWithStories();
    expect(await ids(dir, 'web/src/look.css')).toEqual([BUTTON, CARD]);
  });
});

describe('a story the import graph doesn’t hold', () => {
  it('is reached through its package, as before', async () => {
    const { 'web/src/Card.stories.tsx': _card, ...graph } = GRAPH;
    const dir = shopWithStories(graph);
    expect(await reached(dir, 'web/src/Button.tsx')).toEqual([
      { id: BUTTON, reachedBy: ['it depends on web/src/Button.tsx, directly or not'] },
      {
        id: CARD,
        reachedBy: [
          'it is in @shop/web, which the change touches',
          'it is in @shop/web, which the change reaches (web/src/Button.stories.tsx, which depends on web/src/Button.tsx)',
        ],
      },
    ]);
  });
});

describe('a scenario file outside every package', () => {
  it('reaches its own scenario, not every scenario', async () => {
    const dir = shopWithStories();
    expect(await reached(dir, 'contracts/a.rehearse.yaml')).toEqual([
      { id: 'contracts/a.rehearse.yaml', reachedBy: ['its own file changed'] },
    ]);
  });

  it('leaves the manifest reaching every scenario', async () => {
    const dir = shopWithStories();
    expect(await ids(dir, 'rehearse.yaml')).toEqual([
      BUTTON,
      CARD,
      'contracts/a.rehearse.yaml',
      'contracts/b.rehearse.yaml',
    ]);
  });
});
