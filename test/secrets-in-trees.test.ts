import { describe, expect, it } from 'vitest';
import { cli, scratch } from './helpers.ts';

const SERVER = `import { createServer } from 'node:http';
const port = Number(process.argv[process.argv.indexOf('--port') + 1]);
createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(\`<!doctype html><html lang="en"><head><title>Sign in</title></head><body><main>
<h1>Sign in</h1>
<label>Name <input name="name"></label>
<label>Password <input type="password" name="pw"></label>
<label>Code <input name="code" autocomplete="one-time-code"></label>
<label>Masked <input name="masked" style="-webkit-text-security: disc"></label>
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

const FLOW = `name: Signing in keeps what was typed in a secret field out of the tree
service: app
steps:
  - fill: Name
    with: plain-name-1
  - fill: Password
    with: pw-value-1
  - fill: Code
    with: code-value-1
  - fill: Masked
    with: masked-value-1
`;

const SECRETS = ['pw-value-1', 'code-value-1', 'masked-value-1'];

describe('a value typed into a secret field', () => {
  it('stays out of a flow’s observed trees, while a plain field’s value stays in', async () => {
    const dir = scratch({ 'server.mjs': SERVER, 'rehearse.yaml': MANIFEST, 'login.flow.yaml': FLOW });
    const out = await cli(dir, 'run', 'login.flow.yaml', '--json');
    const run = out.json as { ok: boolean; observed: { steps: { tree: string | null }[] } };
    expect(run.ok).toBe(true);
    const seen = run.observed.steps.map((s) => s.tree ?? '').join('\n');
    for (const secret of SECRETS) expect(seen).not.toContain(secret);
    expect(seen).toContain('plain-name-1');
    expect(seen).toContain('‹secret›');
  });

  it('stays out of drive snapshot, whole or named', async () => {
    const dir = scratch({ 'server.mjs': SERVER, 'rehearse.yaml': MANIFEST });
    expect((await cli(dir, 'drive', 'start', '--service', 'app', '--json')).json).toMatchObject({ ok: true });
    try {
      await cli(dir, 'drive', 'fill', '--name', 'Name', '--with', 'plain-name-2', '--json');
      await cli(dir, 'drive', 'fill', '--name', 'Password', '--with', 'pw-value-2', '--json');
      const whole = (await cli(dir, 'drive', 'snapshot', '--json')).json as { tree: string };
      expect(whole.tree).not.toContain('pw-value-2');
      expect(whole.tree).toContain('plain-name-2');
      expect(whole.tree).toContain('textbox "Password": ‹secret›');
      const named = (await cli(dir, 'drive', 'snapshot', '--name', 'Password', '--json')).json as {
        tree: string;
      };
      expect(named.tree).not.toContain('pw-value-2');
      const text = await cli(dir, 'drive', 'snapshot');
      expect(text.text).not.toContain('pw-value-2');
    } finally {
      await cli(dir, 'drive', 'stop', '--json');
    }
  });
});

const TRICKY_SERVER = `import { createServer } from 'node:http';
const port = Number(process.argv[process.argv.indexOf('--port') + 1]);
createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(\`<!doctype html><html lang="en"><head><title>Pay</title></head><body><main>
<h1>Pay</h1>
<label>Pass phrase <input type="password" name="pp" placeholder="At least 8 characters"></label>
<label>PIN: 4 digits <input type="password" name="pin"></label>
<table><tr><th>Card</th><td><input aria-label="Card number" autocomplete="billing cc-number"></td></tr></table>
<label>Month <select autocomplete="cc-exp-month"><option>March</option><option selected>September</option></select></label>
<label>Shown <input type="password" name="shown" id="shown"></label>
<button type="button" onclick="document.getElementById('shown').type = 'text'">Show</button>
</main></body></html>\`);
}).listen(port, '127.0.0.1');
`;

const TRICKY_FLOW = `name: Paying keeps every secret out of the tree
service: app
steps:
  - fill: Pass phrase
    with: phrase-value-9
  - fill: 'PIN: 4 digits'
    with: pin-value-9
  - fill: Card number
    with: card-value-9
  - fill: Shown
    with: shown-value-9
  - click: Show
`;

describe('a secret in a tree, wherever Playwright writes it', () => {
  it('is hidden on a child line, in a quoted name, in an ancestor’s name, in a select, and after a show toggle', async () => {
    const dir = scratch({
      'server.mjs': TRICKY_SERVER,
      'rehearse.yaml': MANIFEST,
      'pay.flow.yaml': TRICKY_FLOW,
    });
    const out = await cli(dir, 'run', 'pay.flow.yaml', '--json');
    const run = out.json as { ok: boolean; observed: { steps: { tree: string | null }[] } };
    expect(run.ok).toBe(true);
    const seen = run.observed.steps.map((s) => s.tree ?? '').join('\n');
    for (const secret of ['phrase-value-9', 'pin-value-9', 'card-value-9', 'shown-value-9', 'September'])
      expect(seen).not.toContain(secret);
    expect(seen).toContain('March');
  });
});

const SHAPED_SERVER = `import { createServer } from 'node:http';
const port = Number(process.argv[process.argv.indexOf('--port') + 1]);
createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(\`<!doctype html><html lang="en"><head><title>Keys</title></head><body><main>
<h1>Keys</h1>
<label>Spaced <input type="password" name="spaced"></label>
<label>Key <textarea autocomplete="current-password" name="key"></textarea></label>
<label>Simple <input type="password" name="simple"></label>
<button type="button">Reset password</button>
<div id="swap"><label>Swapped <input type="password" name="swapped" id="swapped"></label></div>
<button type="button" onclick="const v = document.getElementById('swapped').value; document.getElementById('swap').innerHTML = '<label>Swapped <input type=text name=swapped></label>'; document.querySelector('[name=swapped]').value = v;">Reveal swapped</button>
<shadow-pass></shadow-pass>
<script>
customElements.define('shadow-pass', class extends HTMLElement {
  connectedCallback() {
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = '<label>Shadow pass <input type=password></label><button type=button>Reveal shadow</button>';
    root.querySelector('button').addEventListener('click', () => { root.querySelector('input').type = 'text'; });
  }
});
</script>
</main></body></html>\`);
}).listen(port, '127.0.0.1');
`;

const SHAPED_FLOW = `name: Secrets keep hidden whatever their shape
service: app
steps:
  - fill: Spaced
    with: "alpha  bravo\\tcharlie"
  - fill: Key
    with: "firstline9\\nsecondline9"
  - fill: Simple
    with: password
  - click: Reset password
  - fill: Swapped
    with: swapped-value-7
  - click: Reveal swapped
  - fill: Shadow pass
    with: shadow-value-7
  - click: Reveal shadow
`;

describe('a secret whose shape Playwright changes', () => {
  it('is hidden with its whitespace collapsed, across lines, after a swap or a toggle in a shadow root, and a password that is a word blocks no click', async () => {
    const dir = scratch({
      'server.mjs': SHAPED_SERVER,
      'rehearse.yaml': MANIFEST,
      'keys.flow.yaml': SHAPED_FLOW,
    });
    const out = await cli(dir, 'run', 'keys.flow.yaml', '--json');
    const run = out.json as {
      ok: boolean;
      failures: unknown[];
      observed: { steps: { tree: string | null }[] };
    };
    expect(run.failures).toEqual([]);
    expect(run.ok).toBe(true);
    const seen = run.observed.steps.map((s) => s.tree ?? '').join('\n');
    for (const secret of [
      'alpha',
      'charlie',
      'firstline9',
      'secondline9',
      'swapped-value-7',
      'shadow-value-7',
    ])
      expect(seen).not.toContain(secret);
    expect(seen).toContain('button "Reset ‹secret›"');
    expect(seen).toContain('heading "Keys" [level=1]');
  });
});

const LATE_SERVER = `import { createServer } from 'node:http';
const port = Number(process.argv[process.argv.indexOf('--port') + 1]);
createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(\`<!doctype html><html lang="en"><head><title>Keys</title></head><body><main>
<h1>Keys</h1>
<key-field></key-field>
<table><tr><th>Key: one</th><td><label>Quoted <input type="password" name="quoted"></label></td></tr></table>
<button type="button" onclick="document.querySelector('[name=quoted]').type = 'text'">Show quoted</button>
<div id="otp"><label>Code <input autocomplete="one-time-code" name="code" oninput="if (this.value.length === 6) document.getElementById('otp').textContent = 'Code ' + this.value + ' accepted'"></label></div>
<script>
customElements.define('key-field', class extends HTMLElement {
  connectedCallback() {
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = '<label>Api key <input type=password value="prefilled-shadow-7"></label><button type=button>Reveal key</button>';
    root.querySelector('button').addEventListener('click', () => { root.querySelector('input').type = 'text'; });
  }
});
</script>
</main></body></html>\`);
}).listen(port, '127.0.0.1');
`;

describe('a secret Rehearse must notice between snapshots', () => {
  it('is hidden in drive when a shadow field set by the page is revealed before any snapshot', async () => {
    const dir = scratch({ 'server.mjs': LATE_SERVER, 'rehearse.yaml': MANIFEST });
    expect((await cli(dir, 'drive', 'start', '--service', 'app', '--json')).json).toMatchObject({ ok: true });
    try {
      await cli(dir, 'drive', 'click', '--name', 'Reveal key', '--json');
      const tree = ((await cli(dir, 'drive', 'snapshot', '--json')).json as { tree: string }).tree;
      expect(tree).not.toContain('prefilled-shadow-7');
    } finally {
      await cli(dir, 'drive', 'stop', '--json');
    }
  });

  it('is hidden with both kinds of quote in a quoted key, and when a one-time code replaces its own field', async () => {
    const flow = `name: Quotes and codes stay hidden
service: app
steps:
  - fill: Quoted
    role: textbox
    with: "q\\"u'o{te9"
  - click: Show quoted
  - fill: Code
    with: "918273"
`;
    const dir = scratch({ 'server.mjs': LATE_SERVER, 'rehearse.yaml': MANIFEST, 'late.flow.yaml': flow });
    const run = (await cli(dir, 'run', 'late.flow.yaml', '--json')).json as {
      ok: boolean;
      observed: { steps: { tree: string | null }[] };
    };
    expect(run.ok).toBe(true);
    const seen = run.observed.steps.map((s) => s.tree ?? '').join('\n');
    expect(seen).not.toContain('o{te9');
    expect(seen).not.toContain('918273');
  });
});
