import { cpSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Comparison } from '../src/compare/index.ts';
import { cli, gitIn, meets, scratch } from './helpers.ts';

const FIXTURES = path.join(import.meta.dirname, 'fixtures');
const ROOT = path.join(import.meta.dirname, '..');

type Piece = {
  ok: boolean;
  observed: {
    schemes: Record<
      string,
      { tree: string | null; threw: string | null; errors: string[]; violations: { id: string }[] }
    >;
  };
};

describe('pieces', () => {
  it('render each story with its meta, the preview and Storybook’s hooks, in light and dark, on a fixed clock', async () => {
    const ui = path.join(FIXTURES, 'ui');
    const warning = (await cli(ui, 'run', 'src/Badge.stories.tsx#Warning', '--json')).json as Piece;
    meets('observation', warning);
    expect(warning.ok).toBe(true);
    expect(warning.observed.schemes.light!.tree).toBe(
      '- main:\n  - status "Low stock (warning)": ⚠ Low stock',
    );
    expect(Object.keys(warning.observed.schemes)).toEqual(['light', 'dark']);
    expect(warning.observed.schemes.light!.violations).toEqual([]);
    const dated = (await cli(ui, 'run', 'src/Badge.stories.tsx#Dated', '--json')).json as Piece;
    expect(dated.observed.schemes.light!.tree).toContain('Updated 2026-01-15');
    const broken = await cli(ui, 'run', 'src/Broken.stories.tsx#Throws', '--json');
    expect(broken.code).toBe(1);
    expect((broken.json as Piece).observed.schemes.light!.threw).toContain('broken on purpose');
  });

  it('compare their trees between a base and a head', async () => {
    const dir = scratch();
    cpSync(path.join(FIXTURES, 'ui'), dir, { recursive: true });
    symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'));
    writeFileSync(path.join(dir, '.gitignore'), 'node_modules\n.rehearse\n');
    writeFileSync(
      path.join(dir, 'rehearse.yaml'),
      "checkout: .\nscenarios:\n  pieces:\n    paths: ['src/Badge.stories.tsx']\n    preview: .storybook/preview.tsx\n",
    );
    gitIn(dir, 'init', '-q', '-b', 'main');
    gitIn(dir, 'add', '-A');
    gitIn(dir, 'commit', '-qm', 'Pieces');
    gitIn(dir, 'checkout', '-qb', 'change');
    const badge = path.join(dir, 'src/Badge.tsx');
    writeFileSync(badge, readFileSync(badge, 'utf8').replace("'⚠ '", "'! '"));
    gitIn(dir, 'commit', '-qam', 'A plainer warning sign');
    const c = (await cli(dir, 'compare', '--base', 'main', '--json')).json as Comparison;
    meets('comparison', c);
    expect(c.scenarios.map((s) => [s.scenario.id, s.verdict])).toEqual([
      ['src/Badge.stories.tsx#Primary', 'same'],
      ['src/Badge.stories.tsx#Warning', 'unsaid'],
      ['src/Badge.stories.tsx#Dated', 'same'],
    ]);
    expect(c.scenarios[1]!.differences[0]).toMatchObject({
      path: 'light tree line 2',
      base: '"- status \\"Low stock (warning)\\": ⚠ Low stock"',
      head: '"- status \\"Low stock (warning)\\": \\"! Low stock\\""',
    });
    expect(readdirSync(path.join(dir, '.rehearse', 'pieces'))).not.toHaveLength(0);
  });
});

describe('flows', () => {
  type Flow = {
    ok: boolean;
    observed: {
      driver: string;
      said: string | null;
      steps: { n: number; ok: boolean; tree: string | null }[];
    };
  };

  it('run in Rehearse’s browser, signed in as the person, observing the tree after each step', async () => {
    const out = (await cli(path.join(FIXTURES, 'web'), 'run', 'flows/basket.flow.yaml', '--json'))
      .json as Flow;
    meets('observation', out);
    expect(out.ok).toBe(true);
    expect(out.observed.driver).toBe('browser');
    expect(out.observed.steps[0]!.tree).toContain('Signed in as the owner');
    expect(out.observed.steps.map((s) => s.tree?.match(/(\d) in the basket/)?.[1] ?? null)).toEqual([
      '0',
      '0',
      '1',
      '2',
      '2',
    ]);
    expect(out.observed.steps.at(-1)!.tree).toBe('- status "Basket": 2 in the basket');
  });

  it('run on a piece’s canvas', async () => {
    const out = (await cli(path.join(FIXTURES, 'ui'), 'run', 'flows/counter.flow.yaml', '--json'))
      .json as Flow;
    expect(out.ok).toBe(true);
    expect(out.observed.steps.at(-1)!.tree).toContain('2 in the basket');
  });

  it('pass through a service’s own driver, and say it can’t sign in as a person', async () => {
    const out = (await cli(path.join(FIXTURES, 'web'), 'run', 'flows/settings.reach.ts', '--json'))
      .json as Flow;
    expect(out.ok).toBe(true);
    expect(out.observed.driver).toBe('service');
    expect(out.observed.said).toContain('signs in as no one');
    expect(out.observed.steps.map((s) => s.tree?.includes('[checked=true]'))).toEqual([false, true, true]);
  });

  it('say which step stopped, and what is near the name it looked for', async () => {
    const dir = scratch();
    cpSync(path.join(FIXTURES, 'web'), dir, { recursive: true });
    writeFileSync(
      path.join(dir, 'flows/basket.flow.yaml'),
      readFileSync(path.join(dir, 'flows/basket.flow.yaml'), 'utf8').replace(
        'click: Add to basket\n    role: button',
        'click: Add to baskit',
      ),
    );
    const out = await cli(dir, 'run', 'flows/basket.flow.yaml', '--json');
    expect(out.code).toBe(1);
    expect(out.json).toMatchObject({
      ok: false,
      failures: [
        { step: 3, text: 'click “Add to baskit”', got: expect.stringContaining('Close to it on screen') },
      ],
    });
  });
});

describe('rehearse drive', () => {
  it('starts a browser on the service, acts by name, and stops it with what it brought up', async () => {
    const web = path.join(FIXTURES, 'web');
    const start = await cli(web, 'drive', 'start', '--json');
    try {
      meets('drive', start.json);
      expect(start.json).toMatchObject({ ok: true, command: 'start', driver: 'browser' });
      expect((await cli(web, 'drive', 'click', '--name', 'Add to basket', '--json')).json).toMatchObject({
        ok: true,
      });
      const missing = await cli(web, 'drive', 'click', '--name', 'Nothing', '--json');
      expect(missing.code).toBe(1);
      meets('drive', missing.json);
      expect(missing.json).toMatchObject({ ok: false, failure: 'not_found' });
      expect(
        (await cli(web, 'drive', 'snapshot', '--name', 'Basket', '--role', 'status', '--json')).json,
      ).toMatchObject({ tree: '- status "Basket": 1 in the basket' });
    } finally {
      expect((await cli(web, 'drive', 'stop', '--json')).json).toMatchObject({ ok: true, command: 'stop' });
    }
    expect((await cli(web, 'drive', 'snapshot', '--json')).json).toMatchObject({
      ok: false,
      failure: 'not_running',
    });
    expect((await cli(web, 'services', '--json')).json).toMatchObject({
      services: [{ running: [] }, { running: [] }],
    });
  });

  it('passes steps through a service’s own driver', async () => {
    const web = path.join(FIXTURES, 'web');
    expect((await cli(web, 'drive', 'start', '--service', 'desk', '--json')).json).toMatchObject({
      ok: true,
      driver: 'service',
    });
    try {
      expect((await cli(web, 'drive', 'click', '--name', 'Ask before closing', '--json')).json).toMatchObject(
        { v: 1, ok: true, driver: 'service' },
      );
      expect(((await cli(web, 'drive', 'snapshot', '--json')).json as { tree: string }).tree).toContain(
        '[checked=true]',
      );
    } finally {
      await cli(web, 'drive', 'stop');
    }
  });

  it('refuses usage in the drive result shape, exiting 2', async () => {
    const out = await cli(path.join(FIXTURES, 'web'), 'drive', 'click', '--json');
    expect(out.code).toBe(2);
    meets('drive', out.json);
  });
});

describe('what the phase 3 review found', () => {
  type Flow = {
    ok: boolean;
    broke: unknown;
    failures: unknown[];
    observed: { steps: { step: Record<string, string>; tree: string | null }[] };
  };

  it('never keeps a token a flow filled in, in its steps, trees or failures', async () => {
    const dir = scratch();
    cpSync(path.join(FIXTURES, 'web'), dir, { recursive: true });
    writeFileSync(
      path.join(dir, 'flows/token.flow.yaml'),
      "name: The token goes in the search\nservice: web\nsteps:\n  - fill: Search\n    with: 'tok {{token}}'\n  - click: Nothing here\n",
    );
    const out = await cli(dir, 'run', 'flows/token.flow.yaml', '--json');
    const text = JSON.stringify(out.json);
    expect(text).not.toContain('web-owner-token-1');
    const flow = out.json as Flow;
    expect(flow.observed.steps[1]!.step).toEqual({ fill: 'Search', with: 'tok {{token}}' });
    expect(flow.observed.steps[1]!.tree).toContain('{{owner}}');
  });

  it('signs a person in by steps before the flow, and keeps those steps out of it', async () => {
    const dir = scratch();
    cpSync(path.join(FIXTURES, 'web'), dir, { recursive: true });
    const out = (await cli(dir, 'run', 'flows/basket.flow.yaml', '--as', 'clerk', '--json')).json as Flow;
    expect(out.ok).toBe(true);
    expect(out.observed.steps[0]!.tree).toContain('Signed in as the clerk');
    expect(out.observed.steps).toHaveLength(5);
  });

  it('fails a piece whose module never mounts, saying why', async () => {
    const dir = scratch();
    cpSync(path.join(FIXTURES, 'ui'), dir, { recursive: true });
    symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'));
    writeFileSync(
      path.join(dir, 'src/Missing.stories.tsx'),
      "import { Gone } from './does-not-exist';\nexport default { component: Gone };\nexport const Default = {};\n",
    );
    const out = await cli(dir, 'run', 'src/Missing.stories.tsx#Default', '--json');
    expect(out.code).toBe(1);
    expect((out.json as Piece).observed.schemes.light!.threw).toMatch(/never rendered/);
  });

  it('observes a piece the same way twice, whatever else holds a port', async () => {
    const ui = path.join(FIXTURES, 'ui');
    const { startPieceServer } = await import('../src/kinds/index.ts');
    const other = await startPieceServer({ dir: ui, state: scratch(), pieces: [] });
    try {
      const a = (await cli(ui, 'run', 'src/Badge.stories.tsx#Dated', '--json')).json as Piece;
      const b = (await cli(ui, 'run', 'src/Badge.stories.tsx#Dated', '--json')).json as Piece;
      expect(a.observed.schemes.light!.errors).toEqual([]);
      expect(b.observed).toEqual(a.observed);
    } finally {
      await other.close();
    }
  });

  it('answers only the CLI that started it', async () => {
    const web = path.join(FIXTURES, 'web');
    await cli(web, 'drive', 'start', '--json');
    try {
      const state = JSON.parse(readFileSync(path.join(web, '.rehearse', 'drive.json'), 'utf8')) as {
        port: number;
        secret: string;
      };
      expect(
        (
          await fetch(`http://127.0.0.1:${state.port}/`, {
            method: 'POST',
            body: JSON.stringify({ command: 'screenshot', file: '/tmp/x.png' }),
          })
        ).status,
      ).toBe(403);
      const bad = await fetch(`http://127.0.0.1:${state.port}/`, {
        method: 'POST',
        headers: { 'x-rehearse-drive': state.secret },
        body: JSON.stringify({ command: 'click' }),
      });
      expect(await bad.json()).toMatchObject({ ok: false, failure: 'usage' });
      const snap = (await cli(web, 'drive', 'snapshot', '--json')).json as { tree: string };
      expect(snap.tree).not.toContain('web-owner-token-1');
    } finally {
      await cli(web, 'drive', 'stop');
    }
  });
});

type DrivenFlow = { ok: boolean; observed: { steps: { tree: string | null }[] } };

const SAYS_WHAT_RAN = `import { appendFileSync } from 'node:fs';
appendFileSync(new URL('./said.log', import.meta.url), process.argv[2] + '\\n');
`;

const SIGNS_IN_WITH_A_NEW_TOKEN_EACH_TIME = `import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
const count = new URL('./signed.txt', import.meta.url);
const n = (existsSync(count) ? Number(readFileSync(count, 'utf8')) : 0) + 1;
writeFileSync(count, String(n));
appendFileSync(new URL('./said.log', import.meta.url), 'signIn\\n');
process.stdout.write(JSON.stringify({ people: { owner: 'owner-token-' + n } }));
`;

const desk = (o: { isolated: boolean; saysWhatRan: boolean; lingers?: number }) => [
  '  desk:',
  `    up: ${o.saysWhatRan ? 'node said.mjs up && ' : ''}node fake-drive.mjs start --scenario {{world}}${o.lingers ? ` --linger ${o.lingers}` : ''}`,
  `    down: node fake-drive.mjs stop${o.saysWhatRan ? ' && node said.mjs down' : ''}`,
  '    ready: { command: node fake-drive.mjs snapshot }',
  ...(o.isolated ? ['    isolate: { env: FAKE_DRIVE_DIR }'] : []),
  '    drive: node fake-drive.mjs',
];

function webWith(manifest: string[], files: Record<string, string> = {}): string {
  const dir = scratch();
  cpSync(path.join(FIXTURES, 'web'), dir, { recursive: true });
  writeFileSync(
    path.join(dir, 'flows/settings-again.reach.ts'),
    readFileSync(path.join(dir, 'flows/settings.reach.ts'), 'utf8').replace(
      "name: 'Settings'",
      "name: 'Settings, again'",
    ),
  );
  const all = {
    'said.mjs': SAYS_WHAT_RAN,
    'sign.mjs': SIGNS_IN_WITH_A_NEW_TOKEN_EACH_TIME,
    'rehearse.yaml': [...manifest, ''].join('\n'),
    ...files,
  };
  for (const [file, text] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  }
  return dir;
}

async function runInThisOrder(dir: string, ids: string[]) {
  const { runSide } = await import('../src/run/index.ts');
  const { loadManifest } = await import('../src/manifest/index.ts');
  const { readScenarios } = await import('../src/scenarios/index.ts');
  const m = loadManifest(path.join(dir, 'rehearse.yaml'));
  const all = (await readScenarios(m, dir)).scenarios;
  const side = await runSide(
    m,
    dir,
    ids.map((id) => all.find((s) => s.id === id)!),
    { world: null, as: null, real: new Set(), keepUp: false, progress: () => undefined, ref: null },
  );
  const treesOf = (id: string): (string | null)[] =>
    (side.observations.get(id)?.observed as DrivenFlow['observed'] | undefined)?.steps.map((s) => s.tree) ??
    [];
  return { side, treesOf };
}

const asking = (trees: (string | null)[]) => trees.map((t) => t?.match(/checked=(\w+)/)?.[1] ?? null);

const saidIn = (dir: string) => readFileSync(path.join(dir, 'said.log'), 'utf8').trim().split('\n');

describe('flows through a service’s own driver', () => {
  it('take the app down, build the world, bring it up, add to it and sign in again, in that order, between two flows', async () => {
    const dir = webWith([
      'checkout: .',
      'services:',
      ...desk({ isolated: true, saysWhatRan: true }),
      'signIn: node sign.mjs',
      'people:',
      '  owner: { default: true }',
      'worlds:',
      '  quiet: { default: true, before: node said.mjs before, add: node said.mjs add }',
      'scenarios:',
      "  flows: ['flows/*.reach.ts']",
    ]);
    const { side, treesOf } = await runInThisOrder(dir, [
      'flows/settings.reach.ts',
      'flows/settings-again.reach.ts',
    ]);
    expect(side.notRun).toEqual([]);
    expect(saidIn(dir)).toEqual([
      'before',
      'up',
      'add',
      'signIn',
      'down',
      'before',
      'up',
      'add',
      'signIn',
      'down',
    ]);
    expect(asking(treesOf('flows/settings.reach.ts'))).toEqual(['false', 'true', 'true']);
    expect(asking(treesOf('flows/settings-again.reach.ts'))).toEqual(['false', 'true', 'true']);
  });

  it('sign people in again when the app comes up afresh, so a flow after it signs in with the new tokens', async () => {
    const dir = webWith([
      'checkout: .',
      'services:',
      '  web:',
      '    up: node server.mjs --port {{port}}',
      '    port: auto',
      '    ready: http://127.0.0.1:{{port}}/',
      ...desk({ isolated: true, saysWhatRan: false }),
      'signIn: node sign.mjs',
      'people:',
      "  owner: { default: true, browser: { headers: { Authorization: 'Bearer {{token}}' } } }",
      'worlds:',
      '  quiet: { default: true }',
      'defaults: { service: web }',
      'scenarios:',
      "  flows: ['flows/*.flow.yaml', 'flows/*.reach.ts']",
    ]);
    const server = path.join(dir, 'server.mjs');
    writeFileSync(
      server,
      readFileSync(server, 'utf8').replace(
        "const people = { 'web-owner-token-1': 'the owner' };",
        'const people = Object.fromEntries([1, 2, 3].map((n) => [`owner-token-${n}`, `the owner (sign-in ${n})`]));',
      ),
    );
    const { side, treesOf } = await runInThisOrder(dir, [
      'flows/settings.reach.ts',
      'flows/settings-again.reach.ts',
      'flows/basket.flow.yaml',
    ]);
    expect(side.notRun).toEqual([]);
    expect(saidIn(dir)).toEqual(['signIn', 'signIn']);
    expect(treesOf('flows/basket.flow.yaml')[0]).toContain('Signed in as the owner (sign-in 2)');
  });

  it('bring the app up afresh for the first flow too, when it was already up', async () => {
    const dir = scratch();
    cpSync(path.join(FIXTURES, 'web'), dir, { recursive: true });
    expect((await cli(dir, 'up', 'desk')).code).toBe(0);
    try {
      const { runningServices } = await import('../src/services/index.ts');
      const up = runningServices(dir).find((r) => r.name === 'desk')!;
      writeFileSync(
        path.join(up.scratch!, 'fake-drive.json'),
        JSON.stringify({ asking: true, world: 'quiet' }),
      );
      const out = (await cli(dir, 'run', 'flows/settings.reach.ts', '--json')).json as DrivenFlow;
      expect(out.ok).toBe(true);
      expect(asking(out.observed.steps.map((s) => s.tree))).toEqual(['false', 'true', 'true']);
    } finally {
      await cli(dir, 'down');
    }
  });

  it('bring the app up afresh for the first flow too, when another kind used it first', async () => {
    const dir = webWith(
      [
        'checkout: .',
        'services:',
        ...desk({ isolated: false, saysWhatRan: false }),
        'worlds:',
        '  quiet: { default: true }',
        'scenarios:',
        "  flows: ['flows/*.reach.ts']",
        "  files: ['checks/*.rehearse.yaml']",
      ],
      {
        'checks/asks.rehearse.yaml': [
          'name: Someone asks before closing, before the flow',
          'services: [desk]',
          "run: node fake-drive.mjs click --name 'Ask before closing' > {{output}}/clicked.json",
          'output: { file: clicked.json, layout: json }',
          '',
        ].join('\n'),
      },
    );
    const { side, treesOf } = await runInThisOrder(dir, [
      'checks/asks.rehearse.yaml',
      'flows/settings.reach.ts',
    ]);
    expect(side.observations.get('checks/asks.rehearse.yaml')).toMatchObject({ ok: true });
    expect(asking(treesOf('flows/settings.reach.ts'))).toEqual(['false', 'true', 'true']);
  });

  it('bring the app up afresh when its up hands over a moment after the app is ready', async () => {
    const dir = webWith([
      'checkout: .',
      'services:',
      ...desk({ isolated: false, saysWhatRan: false, lingers: 400 }),
      'worlds:',
      '  quiet: { default: true }',
      'scenarios:',
      "  flows: ['flows/*.reach.ts']",
    ]);
    const { treesOf } = await runInThisOrder(dir, [
      'flows/settings.reach.ts',
      'flows/settings-again.reach.ts',
    ]);
    expect(asking(treesOf('flows/settings-again.reach.ts'))).toEqual(['false', 'true', 'true']);
    expect(await cli(dir, 'up', 'desk')).toMatchObject({ code: 0 });
    try {
      writeFileSync(path.join(dir, 'fake-drive.json'), JSON.stringify({ asking: true, world: 'quiet' }));
      const out = (await cli(dir, 'run', 'flows/settings.reach.ts', '--json')).json as DrivenFlow;
      expect(asking(out.observed.steps.map((s) => s.tree))).toEqual(['false', 'true', 'true']);
    } finally {
      await cli(dir, 'down');
    }
  });

  it('start each from the world afresh, not where the last flow left the app', async () => {
    const dir = scratch();
    cpSync(path.join(FIXTURES, 'web'), dir, { recursive: true });
    writeFileSync(
      path.join(dir, 'flows/settings-again.reach.ts'),
      readFileSync(path.join(dir, 'flows/settings.reach.ts'), 'utf8').replace(
        "name: 'Settings'",
        "name: 'Settings, again'",
      ),
    );
    const c = (await cli(dir, 'list', '--json')).json as { scenarios: { id: string }[] };
    expect(c.scenarios.map((s) => s.id)).toContain('flows/settings-again.reach.ts');
    const { runSide } = await import('../src/run/index.ts');
    const { loadManifest } = await import('../src/manifest/index.ts');
    const { readScenarios } = await import('../src/scenarios/index.ts');
    const m = loadManifest(path.join(dir, 'rehearse.yaml'));
    const flows = (await readScenarios(m, dir)).scenarios.filter((s) => s.file.endsWith('.reach.ts'));
    const side = await runSide(m, dir, flows, {
      world: null,
      as: null,
      real: new Set(),
      keepUp: false,
      progress: () => undefined,
      ref: null,
    });
    for (const f of flows) {
      const steps = (side.observations.get(f.id)!.observed as { steps: { tree: string }[] }).steps;
      expect(steps[0]!.tree).toContain('[checked=false]');
      expect(steps[1]!.tree).toContain('[checked=true]');
    }
  });
});
