import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { describe, expect, it } from 'vitest';
import { liveServices } from '../src/services/index.ts';
import { loadManifest } from '../src/manifest/index.ts';
import type { Comparison } from '../src/compare/index.ts';
import { cli, gitIn, meets, web } from './helpers.ts';

type Flow = {
  ok: boolean;
  observed: { driver: string; said: string | null; steps: { n: number; ok: boolean; tree: string | null }[] };
  artifacts: { kind: string }[];
  broke: { step: string; says: string } | null;
};

const APP = `  app:
    describe: The shop in a window of its own, as an Electron app shows it
    up: >-
      '${chromium.executablePath()}' --headless=new --no-sandbox --remote-debugging-port={{port}}
      --user-data-dir={{scratch}}
      --no-first-run --no-default-browser-check --disable-dev-shm-usage {{web_url}}
    port: auto
    attach: cdp
`;

const PEOPLE = `people:
  guest:
    browser: { cookies: [{ name: who, value: the guest }] }
  visitor: { describe: Has no browser entry }
`;

function withAnApp(more = ''): string {
  const dir = web();
  const manifest = path.join(dir, 'rehearse.yaml');
  writeFileSync(
    manifest,
    readFileSync(manifest, 'utf8')
      .replace('services:\n', `services:\n${APP}${more}`)
      .replace('people:\n', PEOPLE),
  );
  const flow = readFileSync(path.join(dir, 'flows', 'basket.flow.yaml'), 'utf8');
  writeFileSync(path.join(dir, 'flows', 'app.flow.yaml'), flow.replace('service: web', 'service: app'));
  writeFileSync(
    path.join(dir, 'flows', 'a-sign-in.flow.yaml'),
    'name: The owner opens signing in\nservice: app\nsteps:\n  - click: Sign in\n    role: link\n',
  );
  return dir;
}

const nothingUp = async (dir: string) =>
  expect(await liveServices(loadManifest(path.join(dir, 'rehearse.yaml')))).toEqual([]);

describe('a service Rehearse attaches to over the DevTools protocol', () => {
  it('runs a flow in its own window, signed in as the person', async () => {
    const dir = withAnApp();
    const services = await cli(dir, 'services', '--json');
    meets('services', services.json);
    expect(services.json).toMatchObject({
      services: [{ name: 'app', attach: 'cdp' }, { name: 'web', attach: null }, { name: 'desk' }],
    });
    const out = (await cli(dir, 'run', 'flows/app.flow.yaml', '--json')).json as Flow;
    meets('observation', out);
    expect(out).toMatchObject({ ok: true, observed: { driver: 'browser', said: null }, broke: null });
    expect(out.observed.steps[0]!.tree).toContain('Signed in as the owner');
    expect(out.observed.steps.map((s) => s.tree?.match(/(\d) in the basket/)?.[1] ?? null)).toEqual([
      '0',
      '0',
      '1',
      '2',
      '2',
    ]);
    expect(out.artifacts.filter((a) => a.kind === 'screenshot')).toHaveLength(5);
    await nothingUp(dir);
  }, 120_000);

  it('compares its base and its head, a later flow sharing the app from its first address', async () => {
    const dir = withAnApp();
    writeFileSync(path.join(dir, '.gitignore'), '.rehearse/\n');
    gitIn(dir, 'init', '-q', '-b', 'main');
    gitIn(dir, 'add', '-A');
    gitIn(dir, 'commit', '-qm', 'The shop in a window');
    gitIn(dir, 'checkout', '-qb', 'change');
    const server = path.join(dir, 'server.mjs');
    writeFileSync(server, readFileSync(server, 'utf8').replace("?? 'Add to basket'", "?? 'Add to cart'"));
    gitIn(dir, 'commit', '-qam', 'Add to cart');
    const c = (await cli(dir, 'compare', 'flows/a-sign-in.flow.yaml', 'flows/app.flow.yaml', '--json'))
      .json as Comparison;
    meets('comparison', c);
    const scenario = (id: string) => c.scenarios.find((x) => x.scenario.id === id)!;
    const first = scenario('flows/a-sign-in.flow.yaml');
    const later = scenario('flows/app.flow.yaml');
    expect([first.failsOnBase, first.failsOnHead, later.failsOnBase, later.failsOnHead]).toEqual([
      false,
      false,
      false,
      true,
    ]);
    expect(later.failures[0]).toMatchObject({ step: 3, text: 'click “Add to basket” (button)' });
    const signingIn = JSON.parse(readFileSync(first.observations.base!, 'utf8')) as Flow;
    expect(signingIn.observed.said).toBeNull();
    expect(signingIn.observed.steps.at(-1)!.tree).toContain('heading "Sign in"');
    const basket = JSON.parse(readFileSync(later.observations.base!, 'utf8')) as Flow;
    expect(basket.ok).toBe(true);
    expect(basket.observed.steps[0]!.tree).toContain('heading "Shop"');
    expect(basket.observed.said).toBe(
      "app can't be brought up afresh (it needs a down command, and an up that hands over to a daemon), so this flow started where the last one left the app.",
    );
    await nothingUp(dir);
  }, 240_000);

  it('signs a person in by cookies or by steps in its window, and says when it signed no one in', async () => {
    const dir = withAnApp();
    const clerk = (await cli(dir, 'run', 'flows/app.flow.yaml', '--as', 'clerk', '--json')).json as Flow;
    expect(clerk.ok).toBe(true);
    expect(clerk.observed.steps[0]!.tree).toContain('Signed in as the clerk');
    const guest = (await cli(dir, 'run', 'flows/app.flow.yaml', '--as', 'guest', '--json')).json as Flow;
    expect(guest.observed.steps[0]!.tree).toContain('Signed in as the guest');
    const visitor = (await cli(dir, 'run', 'flows/app.flow.yaml', '--as', 'visitor', '--json')).json as Flow;
    expect(visitor.observed.said).toBe(
      'visitor has no browser sign-in in the manifest, so Rehearse signed no one in: app kept whatever sign-in it had.',
    );
    await nothingUp(dir);
  }, 120_000);

  it('lets rehearse drive walk its window, from a start of its own', async () => {
    const dir = withAnApp();
    const start = await cli(
      dir,
      'drive',
      'start',
      '--service',
      'app',
      '--start',
      '/login',
      '--as',
      'visitor',
      '--json',
    );
    try {
      meets('drive', start.json);
      expect(start.json).toMatchObject({ ok: true, command: 'start', driver: 'browser' });
      expect((await cli(dir, 'drive', 'snapshot', '--json')).json).toMatchObject({
        tree: expect.stringContaining('heading "Sign in"'),
      });
      expect(
        (await cli(dir, 'drive', 'fill', '--name', 'Name', '--with', 'Robin', '--json')).json,
      ).toMatchObject({
        ok: true,
      });
      expect(
        (await cli(dir, 'drive', 'click', '--name', 'Sign in', '--role', 'button', '--json')).json,
      ).toMatchObject({ ok: true });
      expect((await cli(dir, 'drive', 'snapshot', '--json')).json).toMatchObject({
        tree: expect.stringContaining('heading "Shop" [level=1]\n  - paragraph: Signed in as Robin'),
      });
    } finally {
      expect((await cli(dir, 'drive', 'stop', '--json')).json).toMatchObject({ ok: true, command: 'stop' });
    }
    await nothingUp(dir);
  }, 120_000);

  it('keeps a secret field’s value out of what rehearse drive shows of its window', async () => {
    const dir = withAnApp();
    expect(
      (await cli(dir, 'drive', 'start', '--service', 'app', '--start', '/masks', '--json')).json,
    ).toMatchObject({ ok: true });
    try {
      expect(
        (await cli(dir, 'drive', 'fill', '--name', 'Expiry', '--with', '12/31', '--json')).json,
      ).toMatchObject({ ok: true });
      expect(
        (await cli(dir, 'drive', 'fill', '--name', 'Note', '--with', 'plain-note-1', '--json')).json,
      ).toMatchObject({ ok: true });
      const { tree } = (await cli(dir, 'drive', 'snapshot', '--json')).json as { tree: string };
      expect(tree).not.toContain('12/31');
      expect(tree).toContain('textbox "Expiry": ‹secret›');
      expect(tree).toContain('plain-note-1');
    } finally {
      await cli(dir, 'drive', 'stop', '--json');
    }
    await nothingUp(dir);
  }, 120_000);

  it('says so when what answers at its url is no DevTools protocol', async () => {
    const dir = withAnApp(`  shop:
    up: node server.mjs --port {{port}}
    port: auto
    ready: http://127.0.0.1:{{port}}/
    attach: cdp
`);
    writeFileSync(
      path.join(dir, 'flows', 'shop.flow.yaml'),
      'name: The shop as a window\nservice: shop\nsteps:\n  - click: Add to basket\n',
    );
    const out = (await cli(dir, 'run', 'flows/shop.flow.yaml', '--json')).json as Flow;
    expect(out.ok).toBe(false);
    expect(out.broke).toMatchObject({
      step: 'driver',
      says: expect.stringMatching(
        /^Rehearse couldn't attach to http:\/\/127\.0\.0\.1:\d+ over the DevTools protocol/,
      ),
    });
    await nothingUp(dir);
  }, 120_000);

  it('is refused with a driver, without a url, for a live try and for recording', async () => {
    const both = withAnApp();
    const manifest = path.join(both, 'rehearse.yaml');
    writeFileSync(
      manifest,
      readFileSync(manifest, 'utf8').replace('    attach: cdp\n', '    attach: cdp\n    drive: node x.mjs\n'),
    );
    expect((await cli(both, 'services', '--json')).json).toMatchObject({
      error: { code: 'manifest', says: expect.stringContaining('app has both a driver and attach') },
    });
    writeFileSync(
      manifest,
      readFileSync(manifest, 'utf8')
        .replace('    drive: node x.mjs\n', '')
        .replace('    port: auto\n    attach', '    attach'),
    );
    expect((await cli(both, 'services', '--json')).json).toMatchObject({
      error: { code: 'manifest', says: expect.stringContaining('give it a port, or a url') },
    });

    const dir = withAnApp();
    expect((await cli(dir, 'try', 'flows/app.flow.yaml', '--json')).json).toMatchObject({
      error: { code: 'usage', says: expect.stringContaining("so it can't be tried live yet") },
    });
    expect(
      (await cli(dir, 'record', 'flows/new.flow.yaml', '--service', 'app', '--json')).json,
    ).toMatchObject({
      error: { code: 'usage', says: expect.stringContaining('shows its own window') },
    });
  });
});
