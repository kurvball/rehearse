import { describe, expect, it } from 'vitest';
import { launch, picks } from '../src/drive/index.ts';
import { cli, scratch } from './helpers.ts';

const SERVER = `import { createServer } from 'node:http';
const port = Number(process.argv[process.argv.indexOf('--port') + 1]);
createServer((req, res) => {
  if (req.url === '/api/detail') {
    setTimeout(() => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ label: 'Head' }));
    }, 800);
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(\`<!doctype html><html lang="en"><head><title>Late</title></head><body><main>
<h1>Late</h1>
<p id="place">Opening the scenario…</p>
<p id="said"></p>
<script>
fetch('/api/detail').then((r) => r.json()).then((d) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = d.label;
  b.onclick = () => { document.getElementById('said').textContent = 'Showing the head'; };
  document.getElementById('place').replaceWith(b);
});
</script>
</main></body></html>\`);
}).listen(port, '127.0.0.1');
`;

const MANIFEST = `checkout: .
services:
  app:
    up: node server.mjs --port {{port}}
    port: auto
    ready: http://127.0.0.1:{{port}}/
scenarios:
  flows: ['*.flow.yaml']
`;

describe('a step that names an element the page shows only after its data loads', () => {
  it('waits for it, in a flow and in drive', async () => {
    const flow = `name: Showing the head once it loads
service: app
steps:
  - click: Head
    role: button
`;
    const dir = scratch({ 'server.mjs': SERVER, 'rehearse.yaml': MANIFEST, 'late.flow.yaml': flow });
    const run = (await cli(dir, 'run', 'late.flow.yaml', '--json')).json as {
      ok: boolean;
      failures: unknown[];
      observed: { steps: { tree: string | null }[] };
    };
    expect(run.failures).toEqual([]);
    expect(run.ok).toBe(true);
    expect(run.observed.steps.at(-1)!.tree).toContain('Showing the head');
    expect((await cli(dir, 'drive', 'start', '--service', 'app', '--json')).json).toMatchObject({ ok: true });
    try {
      expect((await cli(dir, 'drive', 'click', '--name', 'Head', '--json')).json).toMatchObject({ ok: true });
    } finally {
      await cli(dir, 'drive', 'stop', '--json');
    }
  });

  it('still fails a name the page never shows, saying so', async () => {
    const flow = `name: Clicking what never comes
service: app
steps:
  - click: Tail
    role: button
`;
    const dir = scratch({ 'server.mjs': SERVER, 'rehearse.yaml': MANIFEST, 'never.flow.yaml': flow });
    const run = (await cli(dir, 'run', 'never.flow.yaml', '--json')).json as {
      ok: boolean;
      failures: { got: string }[];
    };
    expect(run.ok).toBe(false);
    expect(run.failures[0]!.got).toContain('Tail');
  });
});

describe('a recording’s look at the names on the page now', () => {
  it('answers at once for a name the page no longer shows, without waiting for it', async () => {
    const browser = await launch();
    try {
      const page = await browser.newPage();
      await page.setContent('<main><button type="button">Head</button></main>');
      const begun = Date.now();
      expect(await picks(page, 'Tail', 'button')).toBe('none');
      expect(Date.now() - begun).toBeLessThan(2_000);
      expect(await picks(page, 'Head', 'button')).toBe('one');
    } finally {
      await browser.close();
    }
  });
});
