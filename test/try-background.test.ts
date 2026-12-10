import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { describe, expect, it } from 'vitest';
import { main } from '../src/cli.ts';
import type { TryEvent, TryEvents } from '../src/live/index.ts';
import { freePort, runningServices } from '../src/services/index.ts';
import { cli, gitIn, meets, scratch, web } from './helpers.ts';

function aChange(): string {
  const dir = web();
  writeFileSync(path.join(dir, '.gitignore'), '.rehearse/\n');
  gitIn(dir, 'init', '-q', '-b', 'main');
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'The shop');
  gitIn(dir, 'checkout', '-qb', 'change');
  const server = path.join(dir, 'server.mjs');
  writeFileSync(server, readFileSync(server, 'utf8').replace("?? 'Add to basket'", "?? 'Add to cart'"));
  gitIn(dir, 'commit', '-qam', 'Add to cart');
  return dir;
}

async function pageOn(port: number): Promise<{ browser: Browser; page: Page }> {
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const page = browser
    .contexts()
    .flatMap((c) => c.pages())
    .find((p) => p.url().startsWith('http'))!;
  return { browser, page };
}

describe('a live try in the background', () => {
  it('starts, tells what the person does a step at a time, points, and stops', async () => {
    const dir = aChange();
    const base = await freePort();
    const head = await freePort();
    const env = {
      ...process.env,
      REHEARSE_MANIFEST: '',
      REHEARSE_TRY_CDP_PORTS: `${base},${head}`,
      REHEARSE_TRY_SCALE: '2',
    };
    const step = async (...argv: string[]) => {
      const out = await main(['try', ...argv, '--json'], { cwd: dir, env, progress: () => undefined });
      return { code: out.code, json: out.json as TryEvents & { error?: { code: string } } };
    };
    const seen: TryEvent[] = [];
    const until = async (found: (e: TryEvent) => boolean): Promise<TryEvent> => {
      for (let asked = 0; asked < 20; asked++) {
        const match = seen.find(found);
        if (match) return match;
        const read = await step('events', '--since', String(seen.length), '--wait', '2');
        meets('try-events', read.json);
        expect(read.json.next).toBe(seen.length + read.json.events.length);
        seen.push(...read.json.events);
      }
      throw new Error(`No such event in ${JSON.stringify(seen)}`);
    };

    const started = await step('start', 'flows/basket.flow.yaml');
    expect(started.code).toBe(0);
    meets('try-events', started.json);
    expect(started.json).toMatchObject({ ended: false });
    expect(started.json.next).toBe(started.json.events.length);
    expect(started.json.events[0]).toMatchObject({
      type: 'ready',
      scenario: 'flows/basket.flow.yaml',
      service: 'web',
      base: { ref: 'main' },
    });
    seen.push(...started.json.events);
    const browsers: Browser[] = [];
    try {
      expect((await step('start')).json).toMatchObject({ error: { code: 'usage' } });

      const { browser, page } = await pageOn(head);
      browsers.push(browser);
      expect(await page.evaluate(() => devicePixelRatio)).toBe(2);
      const cast = await page.context().newCDPSession(page);
      const frame = new Promise<string>((done) =>
        cast.once('Page.screencastFrame', (shown) => done(shown.data)),
      );
      await cast.send('Page.startScreencast', { format: 'png' });
      const png = Buffer.from(await frame, 'base64');
      await cast.send('Page.stopScreencast');
      expect(png.readUInt32BE(16)).toBe(2 * (await page.evaluate(() => innerWidth)));
      await page.getByRole('searchbox', { name: 'Search' }).fill('pens');
      await page.getByRole('button', { name: 'Add to cart' }).click();
      expect(await until((e) => e.type === 'off')).toEqual({
        v: 1,
        type: 'off',
        side: 'head',
        step: { click: 'Add to cart', role: 'button' },
      });
      expect(seen.some((e) => e.type === 'step' && e.side === 'head' && e.index === 0)).toBe(true);

      const pointing = await step('point', 'head');
      expect(pointing.code).toBe(0);
      meets('try-events', pointing.json);
      await page.getByRole('heading', { name: 'Shop' }).click();
      expect(await until((e) => e.type === 'pointed')).toMatchObject({
        side: 'head',
        quote: 'heading "Shop"',
      });
    } finally {
      const stopped = await step('stop');
      for (const browser of browsers) await browser.close().catch(() => undefined);
      expect(stopped.code).toBe(0);
      meets('try-events', stopped.json);
      expect(stopped.json.ended).toBe(true);
      expect(stopped.json.events.at(-1)).toMatchObject({ type: 'ended', why: 'stopped' });
    }

    const all = await step('events');
    expect(all.json.ended).toBe(true);
    expect(all.json.events[0]!.type).toBe('ready');
    expect(all.json.events.at(-1)!.type).toBe('ended');
    expect(all.json.next).toBe(all.json.events.length);
    expect((await step('stop')).json).toMatchObject({ events: [], ended: true });
    expect((await step('point', 'head')).json).toMatchObject({ error: { code: 'no_try' } });
  }, 120_000);

  it('brings down what it was opening when the start is interrupted, as a cancelled MCP call does', async () => {
    const dir = aChange();
    const env = {
      ...process.env,
      REHEARSE_MANIFEST: '',
      REHEARSE_TRY_CDP_PORTS: `${await freePort()},${await freePort()}`,
    };
    const starting = spawn(
      process.execPath,
      [
        path.join(import.meta.dirname, '..', 'src', 'cli.ts'),
        'try',
        'start',
        'flows/basket.flow.yaml',
        '--json',
      ],
      { cwd: dir, env, stdio: ['ignore', 'ignore', 'pipe'] },
    );
    const exited = new Promise((resolve) => starting.on('close', resolve));
    await new Promise<void>((resolve) => {
      let said = '';
      starting.stderr!.setEncoding('utf8').on('data', (d: string) => {
        said += d;
        if (said.includes('Bringing web up')) resolve();
      });
    });
    starting.kill('SIGINT');
    await exited;
    const trying = path.join(dir, '.rehearse', 'try', 'trying.json');
    for (
      let waited = 0;
      waited < 60_000 && (existsSync(trying) || runningServices(dir).length);
      waited += 200
    )
      await new Promise((resolve) => setTimeout(resolve, 200));
    expect(existsSync(trying)).toBe(false);
    expect(runningServices(dir)).toEqual([]);
  }, 120_000);

  it('refuses a step it can’t take, and every step but start when no try has started', async () => {
    const dir = web();
    for (const wrong of [
      ['try', 'events', '--service', 'web'],
      ['try', 'events', '--wait', '601'],
      ['try', 'events', '--since', '-1'],
      ['try', 'point', 'left'],
      ['try', 'stop', 'now'],
      ['try', 'flows/basket.flow.yaml', '--since', '1'],
    ])
      expect((await cli(dir, ...wrong, '--json')).json).toMatchObject({ error: { code: 'usage' } });
    for (const step of ['events', 'stop'])
      expect((await cli(dir, 'try', step, '--json')).json).toMatchObject({ error: { code: 'no_try' } });
    expect((await cli(dir, 'try', 'point', 'head', '--json')).json).toMatchObject({
      error: { code: 'no_try' },
    });
    const refused = await main(['try', 'start', '--json'], {
      cwd: scratch({ 'rehearse.yaml': 'base: main\n' }),
      env: { ...process.env, REHEARSE_MANIFEST: '', REHEARSE_TRY_CDP_PORTS: '9301' },
      progress: () => undefined,
    });
    expect(refused.json).toMatchObject({ error: { code: 'usage' } });
    const tooSharp = await main(['try', 'start', '--json'], {
      cwd: scratch({ 'rehearse.yaml': 'base: main\n' }),
      env: {
        ...process.env,
        REHEARSE_MANIFEST: '',
        REHEARSE_TRY_CDP_PORTS: '9301,9302',
        REHEARSE_TRY_SCALE: '4',
      },
      progress: () => undefined,
    });
    expect(tooSharp.json).toMatchObject({ error: { code: 'usage' } });
  });

  it('waits on a try that is still opening, and forgets one that no longer answers', async () => {
    const dir = web();
    const at = path.join(dir, '.rehearse', 'try');
    mkdirSync(at, { recursive: true });
    const trying = path.join(at, 'trying.json');
    const since = new Date().toISOString();
    writeFileSync(path.join(at, 'events.jsonl'), '');
    writeFileSync(trying, JSON.stringify({ pid: process.pid, port: null, secret: null, since }));
    expect((await cli(dir, 'try', 'start', '--json')).json).toMatchObject({ error: { code: 'usage' } });
    expect((await cli(dir, 'try', 'stop', '--json')).json).toMatchObject({ error: { code: 'usage' } });
    expect((await cli(dir, 'try', 'events', '--json')).json).toMatchObject({ events: [], ended: false });

    const nobody = await freePort();
    writeFileSync(trying, JSON.stringify({ pid: process.pid, port: nobody, secret: 'gone', since }));
    const step = { v: 1, type: 'step', side: 'head', index: 0, step: { click: 'Add to basket' } };
    writeFileSync(path.join(at, 'events.jsonl'), `${JSON.stringify(step)}\n{"v":1,"ty`);
    expect((await cli(dir, 'try', 'point', 'head', '--json')).json).toMatchObject({
      error: { code: 'no_try' },
    });
    expect(existsSync(trying)).toBe(false);
    const ended = {
      v: 1,
      type: 'ended',
      why: 'stopped',
      side: null,
      says: 'The live try’s process ended without saying why.',
    };
    for (let read = 0; read < 2; read++) {
      const all = await cli(dir, 'try', 'events', '--json');
      meets('try-events', all.json);
      expect(all.json).toEqual({ v: 1, events: [step, ended], next: 2, ended: true });
    }
  });
});
