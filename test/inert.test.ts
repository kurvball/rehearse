import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cli, meets, scratch, shop } from './helpers.ts';

interface Listed {
  files: string[];
  inert?: string[];
  said: string | null;
  scenarios: { id: string; reachedBy: string[] }[];
}

const listed = async (dir: string, ...files: string[]) => {
  const out = await cli(dir, 'list', '--affected', '--json', '--', ...files);
  meets('list', out.json);
  return out.json as Listed;
};

describe('files whose change reaches no scenario on its own', () => {
  it('a changeset, CI config and a root README reach nothing, and the list says so', async () => {
    const l = await listed(shop(), '.changeset/two-decimals.md', '.github/workflows/ci.yml', 'README.md');
    expect(l.scenarios).toEqual([]);
    expect(l.inert).toEqual(['.changeset/two-decimals.md', '.github/workflows/ci.yml', 'README.md']);
    expect(l.said).toContain(
      '3 files (.changeset/two-decimals.md, .github/workflows/ci.yml, README.md) are outside every package but change no behaviour',
    );
  });

  it('leaves out inert files and still reaches what the rest of the change does', async () => {
    const dir = shop();
    const l = await listed(dir, '.changeset/two-decimals.md', 'packages/api/server.mjs');
    expect(l.inert).toEqual(['.changeset/two-decimals.md']);
    const alone = await listed(dir, 'packages/api/server.mjs');
    expect(l.scenarios.map((s) => s.id)).toEqual(alone.scenarios.map((s) => s.id));
    expect(l.scenarios.length).toBeGreaterThan(0);
  });

  it('still lets a file outside every package that is not inert reach every scenario', async () => {
    const dir = shop();
    const all = (await listed(dir, 'tsconfig.base.json')).scenarios.length;
    expect(all).toBe(JSON.parse(JSON.stringify((await cli(dir, 'list', '--json')).json)).scenarios.length);
    expect((await listed(dir, 'tsconfig.base.json')).inert).toBeUndefined();
  });

  it('keeps markdown inside a package reaching that package', async () => {
    const dir = shop();
    const l = await listed(dir, 'packages/api/README.md');
    expect(l.inert).toBeUndefined();
    expect(l.scenarios.map((s) => s.id)).toEqual(
      (await listed(dir, 'packages/api/server.mjs')).scenarios.map((s) => s.id),
    );
    expect(l.scenarios.length).toBeGreaterThan(0);
  });

  it('reaches a scenario that covers an inert file, or is one', async () => {
    const dir = scratch({
      'rehearse.yaml': "checkout: .\nscenarios:\n  files: ['**/*.rehearse.yaml']\n",
      'ci.rehearse.yaml':
        "name: The CI workflow reads\ncovers: ['.github/workflows/**']\nrun: cp .github/workflows/ci.yml {{output}}/ci.yml\noutput:\n  file: ci.yml\n  layout: lines\n",
      '.github/workflows/ci.yml': 'on: pull_request\n',
    });
    const l = await listed(dir, '.github/workflows/ci.yml');
    expect(l.scenarios.map((s) => [s.id, s.reachedBy])).toEqual([
      ['ci.rehearse.yaml', ['it covers .github/workflows/ci.yml']],
    ]);
  });

  it('counts every file again with affected.inert: []', async () => {
    const dir = shop();
    const manifest = path.join(dir, 'rehearse.yaml');
    writeFileSync(manifest, `${readFileSync(manifest, 'utf8')}affected:\n  inert: []\n`);
    const l = await listed(dir, '.changeset/two-decimals.md');
    expect(l.inert).toBeUndefined();
    expect(l.scenarios.length).toBeGreaterThan(0);
    expect(l.scenarios[0]!.reachedBy).toContain(
      '.changeset/two-decimals.md is outside every package, so it reaches every scenario',
    );
  });

  it('keeps a changelog inside a package reaching that package', async () => {
    const dir = shop();
    const l = await listed(dir, 'packages/report/CHANGELOG.md');
    expect(l.inert).toBeUndefined();
    expect(l.scenarios.map((s) => s.id)).toEqual(
      (await listed(dir, 'packages/report/report.mjs')).scenarios.map((s) => s.id),
    );
  });

  it('still asks the import graph about an inert file, and reaches what it says', async () => {
    const dir = shop();
    writeFileSync(
      path.join(dir, 'graph.mjs'),
      `console.log(JSON.stringify({ v: 1, dependents: { 'README.md': ['packages/report/report.mjs'] }, unknown: [] }));\n`,
    );
    const manifest = path.join(dir, 'rehearse.yaml');
    writeFileSync(manifest, `${readFileSync(manifest, 'utf8')}affected:\n  graph: node graph.mjs\n`);
    const l = await listed(dir, 'README.md');
    expect(l.inert).toEqual(['README.md']);
    expect(l.scenarios.map((s) => s.id)).toEqual(['packages/report/weekly.rehearse.yaml']);
  });

  it('leaves an action or a script under .github live', async () => {
    const dir = shop();
    for (const f of ['.github/actions/report/action.yml', '.github/scripts/prepare.sh']) {
      const l = await listed(dir, f);
      expect(l.inert).toBeUndefined();
      expect(l.scenarios.length).toBeGreaterThan(0);
    }
  });

  it('never counts the manifest or a scenario file as inert, whatever the list says', async () => {
    const dir = shop();
    const manifest = path.join(dir, 'rehearse.yaml');
    writeFileSync(
      manifest,
      `${readFileSync(manifest, 'utf8')}affected:\n  inert: ['*.yaml', '**/*.rehearse.yaml']\n`,
    );
    expect((await listed(dir, 'rehearse.yaml')).inert).toBeUndefined();
    const report = await listed(dir, 'packages/report/weekly.rehearse.yaml');
    expect(report.inert).toBeUndefined();
    expect(report.scenarios.map((s) => s.id)).toContain('packages/report/weekly.rehearse.yaml');
  });
});
