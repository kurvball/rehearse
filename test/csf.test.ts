import { describe, expect, it } from 'vitest';
import { storyExportsOf, defaultExportOf } from '../src/kinds/index.ts';
import { readScenarios } from '../src/scenarios/index.ts';
import { manifestFrom } from '../src/manifest/index.ts';
import path from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import { scratch } from './helpers.ts';

describe('reading CSF without running it', () => {
  it('finds every story export, and none of default, __ or a commented one', () => {
    const code = `import { Badge } from './Badge';
const meta = { ...shared, id: 'custom' } satisfies Meta;
export { meta as default };
export const Primary = {};
// export const Commented = {};
export const Warning: Story = { args: { tone: 'warning' } };
function Helper() {}
export { Helper as WithHelper };
export const __namedExportsOrder = ['Primary'];`;
    expect(storyExportsOf(code)).toEqual(['Primary', 'Warning', 'WithHelper']);
  });

  it('gives each story an id from its file and export, its own name, and its own definition', async () => {
    const dir = scratch({
      'rehearse.yaml': "checkout: .\nscenarios:\n  pieces: ['src/*.stories.tsx']\n",
      'src/Badge.stories.tsx':
        "const meta = { ...shared }; export default meta;\nexport const Primary = {};\nexport const Warning = { name: 'A warning', args: { tone: 'warning' } };\n",
    });
    const m = manifestFrom(
      readFileSync(path.join(dir, 'rehearse.yaml'), 'utf8'),
      path.join(dir, 'rehearse.yaml'),
    );
    const first = (await readScenarios(m, dir)).scenarios;
    expect(first.map((s) => [s.id, s.name])).toEqual([
      ['src/Badge.stories.tsx#Primary', 'Badge · Primary'],
      ['src/Badge.stories.tsx#Warning', 'Badge · A warning'],
    ]);
    writeFileSync(
      path.join(dir, 'src/Badge.stories.tsx'),
      readFileSync(path.join(dir, 'src/Badge.stories.tsx'), 'utf8').replace("'warning'", "'danger'"),
    );
    const second = (await readScenarios(m, dir)).scenarios;
    expect(second[0]!.definition).toBe(first[0]!.definition);
    expect(second[1]!.definition).not.toBe(first[1]!.definition);
    writeFileSync(
      path.join(dir, 'src/Badge.stories.tsx'),
      `import { Icon } from './Icon';\n${readFileSync(path.join(dir, 'src/Badge.stories.tsx'), 'utf8')}export const WithIcon = { args: { icon: Icon } };\n`,
    );
    const afterAnImportForANewStory = (await readScenarios(m, dir)).scenarios;
    expect(afterAnImportForANewStory.slice(0, 2).map((s) => s.definition)).toEqual(
      second.map((s) => s.definition),
    );
  });
});

describe('a reach module, read as data', () => {
  it('reads the default export of literals, with satisfies after it', () => {
    expect(
      defaultExportOf(
        `import type { ReachScript } from 'x';\nexport default {\n  name: 'Sidebar',\n  steps: [\n    { click: 'Show: By environment' }, // a comment\n    { key: 'Escape' },\n    { snapshot: "Change environment…", role: 'menuitem' },\n  ],\n} satisfies ReachScript;\n`,
      ),
    ).toEqual({
      name: 'Sidebar',
      steps: [
        { click: 'Show: By environment' },
        { key: 'Escape' },
        { snapshot: 'Change environment…', role: 'menuitem' },
      ],
    });
    expect(defaultExportOf(`const reach = { name: 'A', steps: [] };\nexport default reach;`)).toEqual({
      name: 'A',
      steps: [],
    });
  });

  it('refuses code it would have to run, saying where', () => {
    expect(() => defaultExportOf(`export default { name: label, steps: [] };`)).toThrow(
      /line 1: only strings/,
    );
    expect(() => defaultExportOf('export default { name: `Hi ${who}` };')).toThrow(/template/);
  });
});

describe('a statement in a story file', () => {
  it('ends at its semicolon or at a new statement, whatever brackets and strings it holds', async () => {
    const { statementAt } = await import('../src/kinds/index.ts');
    const code = `const meta = {\n  title: 'A; B',\n  args: { a: [1, 2] },\n};\nexport default meta;\nexport const One = { render: () => '}' }\nexport const Two = {};\n`;
    expect(statementAt(code, 0)).toBe(`const meta = {\n  title: 'A; B',\n  args: { a: [1, 2] },\n};`);
    expect(statementAt(code, code.indexOf('export const One'))).toBe(
      "export const One = { render: () => '}' }",
    );
  });
});

describe('what the phase 3 review found in reading', () => {
  it('skips type exports, honours includeStories and excludeStories, and reads every declarator', () => {
    expect(
      storyExportsOf(
        `export default { title: 'A', excludeStories: ['mockData'] };\nexport const mockData = {};\nexport const One = {}, Two = {};\nexport { Three, type Props };\n`,
      ),
    ).toEqual(['mockData', 'One', 'Two', 'Three'].filter((n) => n !== 'mockData'));
    expect(
      storyExportsOf(
        `export default { includeStories: /^[A-Z]/ };\nexport const shared = {};\nexport const Shown = {};\n`,
      ),
    ).toEqual(['Shown']);
  });

  it('ends a statement at its end, whatever JSX text or regular expression it holds', async () => {
    const { statementAt } = await import('../src/kinds/index.ts');
    const code = `export const A = { render: () => <p>Don't stop</p>, match: /['"]/g }\nexport const B = {};\n`;
    expect(statementAt(code, 0)).toBe(`export const A = { render: () => <p>Don't stop</p>, match: /['"]/g }`);
  });

  it('reads a reach module’s escapes, ignores an export in a comment, and refuses code after the object', () => {
    expect(
      defaultExportOf(
        `// export default { name: 'old' }\nexport default { name: 'It\\u2019s here', steps: [] };`,
      ),
    ).toEqual({ name: 'It’s here', steps: [] });
    expect(() => defaultExportOf(`export default { name: 'A', steps: [] }.steps;`)).toThrow(
      /code follows the object/,
    );
    expect(defaultExportOf(`export default { name: 'A', steps: [] } satisfies ReachScript;\n`)).toEqual({
      name: 'A',
      steps: [],
    });
  });
});
