import { readFileSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Folding, openLiveTry, pointedIn, Progress, quoteOf, type TryEvent } from '../src/live/index.ts';
import { loadManifest } from '../src/manifest/index.ts';
import { runningServices } from '../src/services/index.ts';
import { cli, gitIn, meets, web } from './helpers.ts';

function sendMail(port: number, lines: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1');
    let buffer = '';
    socket.setEncoding('utf8');
    socket.on('error', reject);
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      for (let end = buffer.indexOf('\r\n'); end !== -1; end = buffer.indexOf('\r\n')) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (/^\d{3} /.test(line)) {
          const next = lines.shift();
          if (next === undefined) socket.end();
          else socket.write(`${next}\r\n`);
        }
      }
    });
    socket.on('close', () => resolve());
  });
}

function aChange(): string {
  const dir = web();
  const manifest = path.join(dir, 'rehearse.yaml');
  writeFileSync(manifest, `inbox: {}\n${readFileSync(manifest, 'utf8')}`);
  writeFileSync(
    manifest,
    readFileSync(manifest, 'utf8').replace(
      'ready: http://127.0.0.1:{{port}}/\n',
      "ready: http://127.0.0.1:{{port}}/\n    env: { SMTP_URL: '{{inbox_url}}' }\n",
    ),
  );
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

async function until<T>(events: readonly TryEvent[], found: (e: TryEvent) => T | undefined): Promise<T> {
  for (let waited = 0; waited < 10_000; waited += 50) {
    for (const event of events) {
      const match = found(event);
      if (match !== undefined) return match;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`No such event in ${JSON.stringify(events)}`);
}

describe('a live try', () => {
  it('ticks the steps a person takes on each side, quotes what they point at, and passes mail on', async () => {
    const dir = aChange();
    const { live, pages } = await openLiveTry({
      manifest: loadManifest(path.join(dir, 'rehearse.yaml')),
      scenario: 'flows/basket.flow.yaml',
      headless: true,
      cwd: dir,
    });
    const events: TryEvent[] = [];
    const reading = (async () => {
      for await (const event of live.events) events.push(event);
    })();
    try {
      const ready = await until(events, (e) => (e.type === 'ready' ? e : undefined));
      expect(ready).toMatchObject({
        scenario: 'flows/basket.flow.yaml',
        service: 'web',
        base: { ref: 'main' },
      });
      expect(ready.steps).toHaveLength(4);

      await pages.base.getByRole('searchbox', { name: 'Search' }).fill('pens');
      await pages.base.getByRole('button', { name: 'Add to basket' }).click();
      await pages.base.getByRole('button', { name: 'Add to basket' }).click();
      await until(events, (e) => (e.type === 'step' && e.side === 'base' && e.index === 3 ? e : undefined));

      await pages.head.getByRole('searchbox', { name: 'Search' }).fill('pens');
      await pages.head.getByRole('button', { name: 'Add to cart' }).click();
      const off = await until(events, (e) => (e.type === 'off' ? e : undefined));
      expect(off).toEqual({
        v: 1,
        type: 'off',
        side: 'head',
        step: { click: 'Add to cart', role: 'button' },
      });

      await live.point('head');
      await pages.head.getByRole('heading', { name: 'Shop' }).click();
      await pages.head.getByRole('button', { name: 'Add to cart' }).click({ modifiers: ['Alt'] });
      const pointed = await until(events, (e) =>
        e.type === 'pointed' && e.role === 'button' ? e : undefined,
      );
      expect(pointed).toMatchObject({ side: 'head', name: 'Add to cart', quote: 'button "Add to cart"' });
      expect(events.filter((e) => e.type === 'pointed').map((e) => e.type === 'pointed' && e.quote)).toEqual([
        'heading "Shop"',
        'button "Add to cart"',
      ]);
      expect(await pages.head.getByRole('status', { name: 'Basket' }).textContent()).toBe('1 in the basket');

      const inbox = runningServices(dir).find(
        (r) => r.name === 'inbox' && path.resolve(r.checkout) === path.resolve(dir),
      );
      await sendMail(inbox!.port!, [
        'HELO web',
        'MAIL FROM:<shop@example.com>',
        'RCPT TO:<owner@example.com>',
        'DATA',
        'Subject: Your basket\r\n\r\nSee http://127.0.0.1/basket\r\n.',
        'QUIT',
      ]);
      const mail = await until(events, (e) => (e.type === 'mail' ? e : undefined));
      expect(mail).toMatchObject({ side: 'head', message: { subject: 'Your basket' } });

      await pages.head.evaluate(
        (elsewhere) => {
          const later = document.createElement('button');
          later.textContent = 'Not yet';
          later.disabled = true;
          const bare = document.createElement('input');
          bare.value = 'kept to myself';
          const same = document.createElement('iframe');
          same.srcdoc = '<button>Inside</button>';
          const other = document.createElement('iframe');
          other.src = elsewhere;
          document.body.append(later, bare, same, other);
        },
        live.head.url.replace('127.0.0.1', 'localhost'),
      );
      const inside = pages.head.frameLocator('iframe[srcdoc]').getByRole('button', { name: 'Inside' });
      const across = pages.head
        .frameLocator('iframe[src*="localhost"]')
        .getByRole('button', { name: 'Add to cart' });
      await inside.waitFor();
      await across.waitFor();
      const pointedAt = async (count: number) =>
        until(events, () => (events.filter((e) => e.type === 'pointed').length >= count ? true : undefined));
      await live.point('head');
      await pages.head.getByRole('button', { name: 'Not yet' }).click({ force: true });
      await pointedAt(3);
      await pages.head.locator('body > input').click({ modifiers: ['Alt'] });
      await pointedAt(4);
      await live.point('head');
      await inside.click();
      await pointedAt(5);
      await live.point('head');
      await across.click();
      await pointedAt(6);
      expect(events.filter((e) => e.type === 'pointed').map((e) => e.type === 'pointed' && e.quote)).toEqual([
        'heading "Shop"',
        'button "Add to cart"',
        'button "Not yet"',
        'textbox',
        'button "Inside"',
        'button "Add to cart"',
      ]);
      expect(await pages.head.getByRole('status', { name: 'Basket' }).textContent()).toBe('1 in the basket');

      await pages.base.goto(new URL('/card', live.base.url).href);
      const password = pages.base.getByRole('textbox', { name: 'Password' });
      await password.fill('hunter2xyz');
      await password.press('Tab');
      await pages.base.getByRole('button', { name: 'Copy hunter2xyz' }).click();
      await pages.base.getByRole('button', { name: 'Copy hunter2xyz' }).click({ modifiers: ['Alt'] });
      const copied = await until(events, (e) =>
        e.type === 'off' && e.side === 'base' && e.step.click !== undefined ? e : undefined,
      );
      expect(copied.step).toEqual({ click: 'Copy ‹secret›', role: 'button' });
      const quoted = await until(events, (e) => (e.type === 'pointed' && e.side === 'base' ? e : undefined));
      expect(quoted).toMatchObject({ name: 'Copy ‹secret›', quote: 'button "Copy ‹secret›"' });
    } finally {
      await live.stop();
      await reading;
    }
    expect(
      events
        .filter((e) => e.type === 'step')
        .map((e) => [e.type === 'step' && e.side, e.type === 'step' && e.index]),
    ).toEqual([
      ['base', 0],
      ['base', 1],
      ['base', 2],
      ['base', 3],
      ['head', 0],
    ]);
    expect(events.at(-1)).toEqual({
      v: 1,
      type: 'ended',
      why: 'stopped',
      side: null,
      says: 'The try was stopped.',
    });
    for (const event of events) meets('try-event', event);
    expect(JSON.stringify(events)).not.toMatch(/hunter2xyz|kept to myself/);
    expect(events.filter((e) => e.type === 'off' && e.step.key !== undefined)).toEqual([]);
    expect(runningServices(dir)).toEqual([]);
  });

  it('refuses a service with a fixed port, which both sides would need', async () => {
    const dir = aChange();
    const manifest = path.join(dir, 'rehearse.yaml');
    writeFileSync(manifest, readFileSync(manifest, 'utf8').replace('port: auto', 'port: 4999'));
    const out = await cli(dir, 'try', 'flows/basket.flow.yaml', '--json');
    expect(out.code).toBe(1);
    expect(out.text).toContain("web listens on port 4999, so the base and the head can't both be up");
  });
});

describe('what a person does, matched to a flow', () => {
  it('folds typing in one field into one fill, and ticks steps in order', () => {
    const folding = new Folding();
    const text = {
      kind: 'text' as const,
      field: '1',
      role: 'searchbox',
      identities: [] as string[],
      plain: true,
      secret: false,
    };
    expect(folding.didOf({ ...text, name: 'Search', value: 'p' })).toEqual({
      fill: 'Search',
      role: 'searchbox',
    });
    expect(folding.didOf({ ...text, name: 'Search', value: 'pe' })).toBeNull();
    expect(folding.didOf({ kind: 'click', role: 'button', name: 'Add' })).toEqual({
      click: 'Add',
      role: 'button',
    });
    const progress = new Progress([
      { fill: 'Search', with: 'pens' },
      { click: 'Add' },
      { snapshot: 'Basket' },
      { key: 'Enter' },
    ]);
    expect(progress.take({ click: 'Add', role: 'button' })).toBe(1);
    expect(progress.lookingFor()).toEqual([{ index: 2, step: { snapshot: 'Basket' } }]);
    expect(progress.take({ fill: 'Search' })).toBeNull();
    expect(progress.take({ key: 'enter' })).toBe(3);
    expect(progress.lookingFor()).toEqual([{ index: 2, step: { snapshot: 'Basket' } }]);
    progress.tick(2);
    expect(progress.lookingFor()).toEqual([]);
  });

  it('takes a loose match only for the next step, and looks three steps ahead at most', () => {
    const form = new Progress([
      { click: 'New' },
      { fill: 'Title' },
      { click: 'Save' },
      { click: 'Search' },
      { type: 'pens' },
    ]);
    expect(form.take({ fill: 'Notes' })).toBeNull();
    expect(form.take({ click: 'New' })).toBe(0);
    expect(form.take({ fill: 'Notes' })).toBeNull();
    expect(form.take({ fill: 'Title', role: 'textbox' })).toBe(1);
    expect(form.take({ click: 'Search' })).toBe(3);
    expect(form.take({ fill: 'Query' })).toBe(4);
    const far = new Progress([
      { click: 'A' },
      { click: 'B' },
      { click: 'C' },
      { click: 'D' },
      { click: 'E' },
    ]);
    expect(far.take({ click: 'E' })).toBeNull();
    expect(far.take({ click: 'D' })).toBe(3);
  });

  it('quotes the nearest named element, or the text pointed at', () => {
    const nodes = [
      { nodeId: '1', role: { value: 'RootWebArea' }, name: { value: 'Shop' }, childIds: ['2'] },
      { nodeId: '2', role: { value: 'paragraph' }, parentId: '1', childIds: ['3'], backendDOMNodeId: 20 },
      {
        nodeId: '3',
        role: { value: 'StaticText' },
        name: { value: 'Signed in  as the owner' },
        parentId: '2',
      },
      {
        nodeId: '4',
        role: { value: 'button' },
        name: { value: 'Save "now"' },
        parentId: '1',
        childIds: ['5'],
      },
      { nodeId: '5', role: { value: 'generic' }, parentId: '4', backendDOMNodeId: 50 },
    ];
    expect(pointedIn(nodes, 20)).toEqual({ role: 'text', name: 'Signed in as the owner' });
    expect(quoteOf(pointedIn(nodes, 50))).toBe('button "Save \\"now\\""');
    expect(quoteOf({ role: 'link', name: 'C:\\Users\\"robin"' })).toBe('link "C:\\\\Users\\\\\\"robin\\""');
    expect(pointedIn(nodes, 99)).toEqual({ role: '', name: '' });
    const more = [
      { nodeId: '1', role: { value: 'RootWebArea' }, childIds: ['2', '4', '6'] },
      { nodeId: '2', role: { value: 'textbox' }, parentId: '1', childIds: ['3'], backendDOMNodeId: 20 },
      { nodeId: '3', role: { value: 'StaticText' }, name: { value: 'kept to myself' }, parentId: '2' },
      { nodeId: '4', role: { value: 'image' }, name: { value: 'Logo' }, parentId: '1', backendDOMNodeId: 40 },
      { nodeId: '6', role: { value: 'LabelText' }, parentId: '1', childIds: ['7'], backendDOMNodeId: 60 },
      { nodeId: '7', role: { value: 'StaticText' }, name: { value: 'Name' }, parentId: '6' },
    ];
    expect(pointedIn(more, 20)).toEqual({ role: 'textbox', name: '' });
    expect(pointedIn(more, 40)).toEqual({ role: 'img', name: 'Logo' });
    expect(pointedIn(more, 60)).toEqual({ role: 'text', name: 'Name' });
  });
});
