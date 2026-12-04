import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import type { Comparison } from '../src/compare/index.ts';
import type { Finding } from '../src/detect/index.ts';
import { cli, gitIn, meets, scratch, shop } from './helpers.ts';

interface Detected {
  v: 1;
  file: string;
  replaced: boolean;
  detected: { base: string; findings: Finding[]; next: string[] };
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

function committed(dir: string): string {
  gitIn(dir, 'init', '-q', '-b', 'main');
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'As it is');
  return dir;
}

async function detectIn(dir: string, ...more: string[]) {
  const out = await cli(dir, 'init', '--detect', '--json', ...more);
  expect(out.code, out.text).toBe(0);
  meets('init', out.json);
  const validated = await cli(dir, 'validate', 'manifest', 'rehearse.yaml', '--json');
  expect(validated.json).toMatchObject({ ok: true });
  const checked = await cli(dir, 'check', '--json');
  expect(checked.code, checked.text).toBe(0);
  meets('check', checked.json);
  const text = readFileSync(path.join(dir, 'rehearse.yaml'), 'utf8');
  return {
    out: out.json as Detected,
    text,
    manifest: parse(text) as Record<string, unknown>,
    checked: checked.json as { scenarios: Record<string, number>; services: number },
  };
}

const kinds = (findings: readonly Finding[], written: boolean) =>
  findings.filter((f) => f.written === written).map((f) => (f.name ? `${f.kind} ${f.name}` : f.kind));

const VITE_APP = {
  'package.json': json({
    name: 'shop-ui',
    private: true,
    type: 'module',
    scripts: { dev: 'vite', build: 'vite build', storybook: 'storybook dev -p 6006' },
    dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' },
    devDependencies: { vite: '^8.0.0', '@storybook/react-vite': '^10.0.0' },
  }),
  'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
  '.gitignore': 'node_modules\n.rehearse\n',
  'index.html': '<!doctype html><div id="root"></div><script type="module" src="/src/main.tsx"></script>\n',
  'src/main.tsx': "import { Button } from './Button';\nexport const app = Button;\n",
  'src/Button.tsx': 'export const Button = (p: { label: string }) => <button>{p.label}</button>;\n',
  'src/Button.stories.tsx':
    "import { Button } from './Button';\nexport default { component: Button };\nexport const Primary = { args: { label: 'Save' } };\nexport const Quiet = { args: { label: 'Later' } };\n",
  'src/forms/Field.stories.tsx':
    "import { Button } from '../Button';\nexport default { component: Button };\nexport const Empty = { args: { label: '' } };\n",
  '.storybook/main.ts': "export default { stories: ['../src/**/*.stories.tsx'] };\n",
  '.storybook/preview.tsx': 'export const parameters = { layout: "centered" };\n',
};

describe('rehearse init --detect, in a Vite app with stories', () => {
  it('writes its dev server on a free port and its stories as pieces, with the preview', async () => {
    const dir = committed(scratch(VITE_APP));
    const { out, text, manifest, checked } = await detectIn(dir);
    expect(manifest).toEqual({
      version: 1,
      base: 'main',
      prepare: 'pnpm install --frozen-lockfile --prefer-offline',
      services: {
        web: {
          up: 'pnpm run dev --port {{port}} --strictPort --host 127.0.0.1',
          port: 'auto',
          ready: 'http://127.0.0.1:{{port}}/',
        },
      },
      scenarios: { pieces: { paths: ['src/**/*.stories.tsx'], preview: '.storybook/preview.tsx' } },
    });
    expect(checked).toMatchObject({ services: 1, scenarios: { piece: 3 } });
    expect(kinds(out.detected.findings, true)).toEqual(['base', 'prepare', 'service web', 'pieces']);
    expect(kinds(out.detected.findings, false)).toEqual([]);
    expect(text).toContain("  # Detected from package.json: Vite's dev server.\n  web:\n");
    expect(text).toContain('# Detected from 2 story files and .storybook/preview.tsx.');
    expect(text).toContain('#   owner:\n');
    expect(text).toContain("  # flows: ['**/*.flow.yaml']\n");
    expect(out.detected.next).toEqual(['rehearse check', 'rehearse list', 'rehearse compare --base main']);
  });
});

const GREETER = {
  'package.json': json({
    name: 'greeter',
    private: true,
    type: 'module',
    scripts: { start: 'node server.mjs' },
  }),
  'package-lock.json': json({
    name: 'greeter',
    lockfileVersion: 3,
    requires: true,
    packages: { '': { name: 'greeter' } },
  }),
  '.gitignore': 'node_modules\n',
  'server.mjs': `import { createServer } from 'node:http';

const port = Number(process.env.PORT ?? 3000);
const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};
createServer((req, res) => {
  if (req.url === '/health') return send(res, 200, { ok: true });
  if (req.url === '/greeting') return send(res, 200, { text: 'Hello', at: new Date().toISOString() });
  send(res, 404, { error: 'not_found' });
}).listen(port, '127.0.0.1');
`,
  'openapi.yaml': 'openapi: 3.1.0\ninfo: { title: Greeter, version: 1.0.0 }\n',
  'calls/greeting.hurl': `# It is up
GET {{api}}/health
HTTP 200

# The greeting says hello
GET {{api}}/greeting
HTTP 200
[Asserts]
jsonpath "$.text" startsWith "Hello"
`,
};

const GREETER_SAYS = `Wrote /work/greeter/rehearse.yaml from what the repository has.

Found and written:
  base         main, the default branch  (refs/heads/main)
  prepare      npm ci  (package-lock.json)
  service api  a Node server that reads PORT, on a free port  (package.json)
  calls        1 .hurl file, sent to api  (calls/**/*.hurl)

Found, not written:
  openapi    openapi.yaml: Rehearse compares calls written in Hurl, and doesn't read an OpenAPI description.
             Write a .hurl file beside the handlers, one call for each answer that matters: https://rehearse.kurvball.ca/guides/calls/
  gitignore  .gitignore: Rehearse keeps base checkouts, its cache and runs in .rehearse/, and git doesn't ignore it.
             Add .rehearse/ to .gitignore.

Next:
  rehearse check                reads the manifest and every scenario file
  rehearse list                 lists every scenario it found
  rehearse compare --base main  on a change: runs each scenario on the base and here, and compares them
`;

describe('rehearse init --detect, in an API with calls', () => {
  it('gives a first real comparison with no hand edits', async () => {
    const dir = committed(scratch(GREETER));
    const begun = performance.now();
    const words = await cli(dir, 'init', '--detect');
    expect(words.text.replaceAll(dir, '/work/greeter')).toBe(GREETER_SAYS);
    const { out, manifest, checked } = await detectIn(dir, '--force');
    expect(manifest).toEqual({
      version: 1,
      base: 'main',
      prepare: 'npm ci',
      services: {
        api: {
          up: 'npm run start',
          port: 'auto',
          ready: 'http://127.0.0.1:{{port}}/health',
          env: { PORT: '{{port}}' },
        },
      },
      scenarios: { calls: ['calls/**/*.hurl'] },
    });
    expect(checked).toMatchObject({ services: 1, scenarios: { call: 2 } });
    expect(kinds(out.detected.findings, false)).toEqual(['openapi', 'gitignore']);
    gitIn(dir, 'checkout', '-qb', 'warmer');
    const server = path.join(dir, 'server.mjs');
    writeFileSync(server, readFileSync(server, 'utf8').replace("text: 'Hello'", "text: 'Hello, friend'"));
    gitIn(dir, 'commit', '-qam', 'A warmer greeting');
    const compared = await cli(dir, 'compare', '--base', 'main', '--json');
    const seconds = (performance.now() - begun) / 1000;
    console.log(`init --detect to a first comparison: ${seconds.toFixed(1)} s`);
    meets('comparison', compared.json);
    const c = compared.json as Comparison;
    expect(c.line).toBe('1 as on the base · 1 changed without saying so');
    expect(c.scenarios.map((s) => [s.scenario.id, s.verdict])).toEqual([
      ['calls/greeting.hurl#It is up', 'same'],
      ['calls/greeting.hurl#The greeting says hello', 'unsaid'],
    ]);
    expect(compared.code).toBe(1);
    expect(seconds).toBeLessThan(60);
  });
});

const MONOREPO = {
  'package.json': json({ name: 'acme', private: true, scripts: { dev: 'pnpm -r --parallel dev' } }),
  'pnpm-workspace.yaml': "packages:\n  - 'apps/*'\n  - 'packages/*'\n",
  'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
  '.gitignore': 'node_modules\ndist\n',
  'apps/web/package.json': json({
    name: '@acme/web',
    private: true,
    scripts: { dev: 'vite --port 5173', build: 'vite build' },
    dependencies: { '@acme/ui': 'workspace:*', react: '^19.0.0', 'react-dom': '^19.0.0' },
    devDependencies: { vite: '^8.0.0' },
  }),
  'apps/web/index.html': '<!doctype html><div id="root"></div>\n',
  'apps/api/package.json': json({
    name: '@acme/api',
    private: true,
    type: 'module',
    scripts: { dev: 'tsx watch src/server.ts' },
  }),
  'apps/api/src/server.ts': "import { app } from './app.js';\napp.listen(app.port);\n",
  'apps/api/src/app.ts':
    "export const app = { port: Number(process.env.PORT ?? 3000), routes: ['/healthz'], listen(p: number) { return p; } };\n",
  'apps/api/calls/items.hurl':
    '# The owner sees the items\nGET {{api}}/items\nAuthorization: Bearer {{owner}}\nHTTP 200\n[Captures]\nfirst: jsonpath "$.items[0].id"\n\n# One item\nGET {{api}}/items/{{first}}\nAuthorization: Bearer {{owner}}\nHTTP 200\n',
  'packages/ui/package.json': json({
    name: '@acme/ui',
    private: true,
    main: 'dist/index.js',
    scripts: { build: 'tsc -p .' },
    dependencies: { react: '^19.0.0' },
    devDependencies: { vite: '^8.0.0' },
  }),
  'packages/ui/src/index.ts': "export { Button } from './Button';\n",
  'packages/ui/src/Button.tsx': 'export const Button = () => <button>Save</button>;\n',
  'packages/ui/src/Button.stories.tsx':
    "import { Button } from './Button';\nexport default { component: Button };\nexport const Primary = {};\n",
  'packages/ui/.storybook/preview.ts': 'export const parameters = {};\n',
};

describe('rehearse init --detect, in a pnpm monorepo', () => {
  it('writes one service per app, builds what they use, and says what it left out', async () => {
    const dir = committed(scratch(MONOREPO));
    const { out, manifest, checked } = await detectIn(dir);
    expect(manifest).toEqual({
      version: 1,
      base: 'main',
      prepare: 'pnpm install --frozen-lockfile --prefer-offline && (cd packages/ui && pnpm run build)',
      services: {
        api: {
          up: 'pnpm run dev',
          cwd: 'apps/api',
          port: 'auto',
          ready: 'http://127.0.0.1:{{port}}/healthz',
          env: { PORT: '{{port}}' },
        },
        web: {
          up: 'pnpm exec vite --port {{port}} --strictPort --host 127.0.0.1',
          cwd: 'apps/web',
          port: 'auto',
          ready: 'http://127.0.0.1:{{port}}/',
        },
      },
      scenarios: {
        pieces: { paths: ['packages/ui/src/**/*.stories.tsx'], preview: '.storybook/preview.ts' },
        calls: ['apps/api/calls/**/*.hurl'],
      },
    });
    expect(checked).toMatchObject({ services: 2, scenarios: { piece: 1, call: 2 } });
    const findings = out.detected.findings;
    expect(kinds(findings, true)).toEqual([
      'base',
      'prepare',
      'build',
      'service api',
      'service web',
      'pieces',
      'calls',
    ]);
    expect(findings.find((f) => f.kind === 'build')).toMatchObject({
      from: 'packages/ui/package.json',
      why: 'pnpm run build: web uses @acme/ui, whose dist/index.js its build writes',
    });
    expect(findings.filter((f) => !f.written)).toEqual([
      expect.objectContaining({
        kind: 'service',
        from: 'package.json',
        why: expect.stringContaining('pnpm -r'),
      }),
      expect.objectContaining({ kind: 'gitignore', next: 'Add .rehearse/ to .gitignore.' }),
    ]);
    expect(findings.find((f) => f.kind === 'calls')?.next).toContain('They use {{owner}}: say who signs in');
    const changed = execFileSync('git', ['-C', dir, 'status', '--porcelain'], { encoding: 'utf8' });
    expect(changed).toBe('?? rehearse.yaml\n');
  });
});

const SHOP_SAYS = `Wrote …/shop/rehearse.yaml from what the repository has.

Found and written:
  base   main, the default branch  (refs/heads/main)
  files  1 file scenario  (packages/report/**/*.rehearse.yaml)

Found, not written:
  calls  packages/api/**/*.hurl: 1 .hurl file sends to {{api}}, and no service was found to answer it.
         Write the service that answers them under services, then add calls: ['packages/api/**/*.hurl'].

Next:
  rehearse check                reads the manifest and every scenario file
  rehearse list                 lists every scenario it found
  rehearse compare --base main  on a change: runs each scenario on the base and here, and compares them
`;

describe('rehearse init --detect, where there is little to find', () => {
  it('leaves out calls no service answers, as the adopt guide shows on the shop', async () => {
    const dir = shop();
    const words = await cli(dir, 'init', '--detect', '--force');
    expect(words.text.replaceAll(dir, '…/shop')).toBe(SHOP_SAYS);
    expect(parse(readFileSync(path.join(dir, 'rehearse.yaml'), 'utf8'))).toEqual({
      version: 1,
      base: 'main',
      scenarios: { files: ['packages/report/**/*.rehearse.yaml'] },
    });
  });

  it('names an OpenAPI file it can’t write, with the next step', async () => {
    const dir = committed(
      scratch({ 'openapi.yaml': 'openapi: 3.1.0\ninfo: { title: Shop, version: 1.0.0 }\n' }),
    );
    const { out, manifest, text } = await detectIn(dir);
    expect(manifest).toEqual({ version: 1, base: 'main' });
    expect(out.detected.findings).toEqual([
      expect.objectContaining({ kind: 'base', written: true }),
      expect.objectContaining({
        kind: 'openapi',
        from: 'openapi.yaml',
        written: false,
        why: expect.stringContaining('calls written in Hurl'),
        next: expect.stringContaining('https://rehearse.kurvball.ca/guides/calls/'),
      }),
      expect.objectContaining({ kind: 'gitignore', written: false }),
    ]);
    expect(text).toContain('# services:\n#   web:\n');
    expect(text).toContain("# scenarios:\n#   pieces: ['src/**/*.stories.tsx']\n");
    const words = await cli(dir, 'init', '--detect', '--force');
    expect(words.text).toContain('Found, not written:');
    expect(words.text).toContain('openapi.yaml: Rehearse compares calls written in Hurl');
    expect(words.text).toContain('rehearse compare --base main');
  });

  it('writes a manifest with every block commented in an empty folder, and refuses one that is there', async () => {
    const dir = scratch();
    const { out, manifest, text } = await detectIn(dir);
    expect(manifest).toEqual({ version: 1, base: 'main' });
    expect(out.detected).toEqual({
      base: 'main',
      findings: [],
      next: ['rehearse check', 'rehearse list', 'rehearse compare --base main'],
    });
    for (const block of [
      '# prepare:',
      '# services:',
      '# people:',
      '# worlds:',
      '# standins:',
      '# scenarios:',
    ])
      expect(text).toContain(block);
    expect((await cli(dir, 'init', '--detect')).code).toBe(1);
    const again = await cli(dir, 'init', '--detect', '--force');
    expect(again.text).toContain('It found nothing to fill in');
    expect((await cli(dir, 'init', '--detect', '--force', '--json')).json).toMatchObject({ replaced: true });
  });
});

const app = (scripts: Record<string, string>, more: Record<string, string> = {}) => ({
  'package.json': json({ name: 'app', private: true, scripts }),
  ...more,
});

describe('rehearse init --detect, reading a dev script', () => {
  it.each([
    ['Next, with npm', app({ dev: 'next dev --turbopack' }), 'web', 'npm run dev -- -p {{port}}'],
    [
      'Vite that names its own port, with Yarn',
      app({ dev: 'cross-env NODE_ENV=development vite --port 3000' }, { 'yarn.lock': '__metadata:\n' }),
      'web',
      'NODE_ENV=development yarn vite --port {{port}} --strictPort --host 127.0.0.1',
    ],
    [
      'Astro behind another script, with pnpm',
      app({ dev: 'pnpm run serve', serve: 'astro dev' }, { 'pnpm-lock.yaml': "lockfileVersion: '9.0'\n" }),
      'web',
      'pnpm run serve --port {{port}} --host 127.0.0.1',
    ],
    [
      'a Node server through nodemon, with Bun',
      app(
        { dev: 'nodemon --watch src -e ts src/index.ts' },
        { 'bun.lock': '{}\n', 'src/index.ts': "Bun.serve({ port: Number(process.env['PORT']) });\n" },
      ),
      'api',
      'bun run dev',
    ],
    [
      'a Bun server that watches itself',
      app(
        { dev: 'bun --watch src/index.ts' },
        { 'bun.lockb': '', 'src/index.ts': 'Bun.serve({ port: Bun.env.PORT });\n' },
      ),
      'api',
      'bun run dev',
    ],
  ])('%s', async (_, files, name, up) => {
    const { manifest } = await detectIn(scratch(files));
    expect(manifest.services).toEqual({ [name]: expect.objectContaining({ up }) });
  });

  it.each([
    ['a tool it doesn’t know', app({ dev: 'docusaurus start' }), "runs docusaurus, and Rehearse can't tell"],
    [
      'a Node server that takes its port another way',
      app({ start: 'node -r dotenv/config server.js' }, { 'server.js': 'listen(process.argv[2]);\n' }),
      "runs server.js, which doesn't read PORT",
    ],
  ])('leaves out %s, and says why', async (_, files, why) => {
    const { out, manifest } = await detectIn(scratch(files));
    expect(manifest.services).toBeUndefined();
    expect(out.detected.findings).toEqual([
      expect.objectContaining({ kind: 'service', written: false, why: expect.stringContaining(why) }),
    ]);
  });

  it('builds a Node server that runs its built output, and reads PORT in its source', async () => {
    const files = app(
      { start: 'node dist/server.js', build: 'tsc', lint: 'tsc --noEmit' },
      {
        'yarn.lock': '# yarn lockfile v1\n',
        'src/server.ts': "export const port = process.env.PORT ?? '3000';\n",
      },
    );
    const { manifest } = await detectIn(scratch(files));
    expect(manifest).toMatchObject({
      prepare: 'yarn install --frozen-lockfile && yarn run build',
      services: { api: { up: 'yarn run start', env: { PORT: '{{port}}' } } },
    });
  });

  it('writes nothing for a script that only builds', async () => {
    const { out } = await detectIn(scratch(app({ dev: 'tsc -w' })));
    expect(out.detected.findings).toEqual([]);
  });
});
