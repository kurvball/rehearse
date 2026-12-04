import { cpSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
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
    const other = await startPieceServer({ dir: ui, pieces: [] });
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

describe('flows through a service’s own driver', () => {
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
