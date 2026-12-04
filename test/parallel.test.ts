import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compare, type Comparison } from '../src/compare/index.ts';
import { loadManifest } from '../src/manifest/index.ts';
import { runSide, type SessionOptions } from '../src/run/index.ts';
import { readScenarios } from '../src/scenarios/index.ts';
import { cli, scratch, shop } from './helpers.ts';

const UP_UNTIL_STOPPED = `up: node -e "setInterval(Boolean, 1e9)"`;

function withBudget(repo: string, services: number): void {
  const file = path.join(repo, 'rehearse.yaml');
  writeFileSync(file, `${readFileSync(file, 'utf8')}budget: { services: ${services} }\n`);
}

async function compared(repo: string, parallel: number): Promise<{ c: Comparison; said: string[] }> {
  const said: string[] = [];
  const c = await compare(loadManifest(path.join(repo, 'rehearse.yaml')), {
    repo,
    cwd: repo,
    head: null,
    base: 'main',
    ids: [],
    affected: false,
    announce: null,
    said: [],
    fresh: true,
    world: null,
    as: null,
    real: new Set(),
    progress: (line) => said.push(line),
    parallel,
  });
  return { c, said };
}

const asRead = (c: Comparison) => ({
  ...c,
  ms: 0,
  scenarios: c.scenarios.map((s) => ({ ...s, observations: null })),
});

const lineAt = (said: string[], starts: string, checkout: string) =>
  said.findIndex((l) => l.startsWith(starts) && l.includes(checkout));

describe('--parallel', () => {
  it('runs the base and the head at once when the budget allows two sets of services, with the same verdicts in the same order', async () => {
    const repo = shop();
    withBudget(repo, 2);
    const one = await compared(repo, 1);
    const two = await compared(repo, 2);
    expect(asRead(two.c)).toEqual(asRead(one.c));
    const base = one.c.base.checkout.path;
    const head = `up in ${repo}:`;
    expect(lineAt(one.said, 'Bringing api', head)).toBeGreaterThan(lineAt(one.said, 'api is down', base));
    expect(lineAt(two.said, 'Bringing api', head)).toBeLessThan(lineAt(two.said, 'api is down', base));
  });

  it('keeps to one set of services at a time when that is the budget', async () => {
    const repo = shop();
    const { c, said } = await compared(repo, 2);
    expect(c.base.ok && c.head.ok).toBe(true);
    expect(lineAt(said, 'Bringing api', `up in ${repo}:`)).toBeGreaterThan(
      lineAt(said, 'api is down', c.base.checkout.path),
    );
  });

  it('runs groups that share no service at the same time', async () => {
    const meet = `import { existsSync, writeFileSync } from 'node:fs';
const [me, other] = process.argv.slice(2);
writeFileSync(new URL('./' + me + '.here', import.meta.url), '');
const begun = Date.now();
while (!existsSync(new URL('./' + other + '.here', import.meta.url))) {
  if (Date.now() - begun > 20000) { console.log('alone'); process.exit(1); }
  await new Promise((resolve) => setTimeout(resolve, 50));
}
console.log('met');
`;
    const check = (me: string, other: string) =>
      [
        `name: ${me} meets ${other}`,
        `services: [${me}]`,
        `run: node meet.mjs ${me} ${other} > {{output}}/met.txt`,
        'output: { file: met.txt, layout: lines }',
        '',
      ].join('\n');
    const dir = scratch({
      'rehearse.yaml': [
        'services:',
        '  a:',
        `    ${UP_UNTIL_STOPPED}`,
        '  b:',
        `    ${UP_UNTIL_STOPPED}`,
        "scenarios:\n  files: ['checks/*.rehearse.yaml']",
        '',
      ].join('\n'),
      'meet.mjs': meet,
      'checks/a.rehearse.yaml': check('a', 'b'),
      'checks/b.rehearse.yaml': check('b', 'a'),
    });
    const m = loadManifest(path.join(dir, 'rehearse.yaml'));
    const { scenarios } = await readScenarios(m, dir);
    const side = await runSide(m, dir, scenarios, options(2));
    expect([...side.observations.values()].map((o) => [o.scenario.id, o.ok])).toEqual([
      ['checks/a.rehearse.yaml', true],
      ['checks/b.rehearse.yaml', true],
    ]);
  });

  it('says what didn’t run in the order a run one at a time gives', async () => {
    const dir = scratch({
      'rehearse.yaml': [
        'services:',
        '  a:',
        `    ${UP_UNTIL_STOPPED}`,
        '  b:',
        `    ${UP_UNTIL_STOPPED}`,
        'defaults: { service: b }',
        "scenarios:\n  calls: ['calls/*.hurl']\n  flows: ['flows/*.flow.yaml']",
        '',
      ].join('\n'),
      'calls/count.hurl': '# Count\nGET {{api}}/count\nHTTP 200\n',
      'flows/a.flow.yaml': 'name: On a\nservice: a\nsteps:\n  - snapshot: Anything\n',
      'flows/b.flow.yaml': 'name: On b\nservice: b\nsteps:\n  - snapshot: Anything\n',
    });
    const m = loadManifest(path.join(dir, 'rehearse.yaml'));
    const all = (await readScenarios(m, dir)).scenarios;
    const inThisOrder = ['calls/count.hurl#Count', 'flows/a.flow.yaml', 'flows/b.flow.yaml'].map((id) =>
      all.find((s) => s.id === id)!,
    );
    const notRun = async (parallel: number) =>
      (await runSide(m, dir, inThisOrder, options(parallel))).notRun.map((n) => [
        n.scenario.id,
        n.step,
        n.says,
      ]);
    const oneAtATime = await notRun(1);
    expect(oneAtATime.map(([id]) => id)).toEqual([
      'calls/count.hurl#Count',
      'flows/a.flow.yaml',
      'flows/b.flow.yaml',
    ]);
    expect(await notRun(2)).toEqual(oneAtATime);
  });

  it('takes a whole number, 1 or more', async () => {
    const repo = shop();
    for (const n of ['0', '-1', '1.5', 'two'])
      expect((await cli(repo, 'compare', '--parallel', n, '--json')).json).toMatchObject({
        error: { code: 'usage' },
      });
    expect(
      (await cli(repo, 'run', 'packages/api/items.hurl#The shop says it is up', '--parallel', '0')).code,
    ).toBe(2);
  });
});

function options(parallel: number): SessionOptions {
  return {
    world: null,
    as: null,
    real: new Set(),
    keepUp: false,
    progress: () => undefined,
    ref: null,
    parallel,
  };
}
