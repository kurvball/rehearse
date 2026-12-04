import { describe, expect, it } from 'vitest';
import { app, committed, detectIn, json, kinds, REACT_AND_VITE } from './detecting.ts';
import { cli, gitIn, scratch } from './helpers.ts';

const PNPM = { 'pnpm-lock.yaml': "lockfileVersion: '9.0'\n" };

describe('rehearse init --detect, where a folder’s name holds glob characters', () => {
  it('escapes them in every kind’s glob, so check reads every scenario', async () => {
    const dir = scratch({
      'package.json': json({ name: 'site', private: true, devDependencies: REACT_AND_VITE }),
      'app/[id]/Badge.stories.tsx': "export default { title: 'Badge' };\nexport const Primary = {};\n",
      'flows/(auth)/[step]/sign-in.flow.yaml': 'name: Sign in\nservice: web\nsteps:\n  - snapshot: Main\n',
      'src/{admin}/reach.ts':
        "export default { name: 'Admin', service: 'web', steps: [{ snapshot: 'Main' }] };\n",
      'calls/v[1]/ping.hurl': '# Ping\nGET http://127.0.0.1:9/ping\nHTTP 200\n',
      'report*s/weekly.rehearse.yaml':
        'name: Weekly\nrun: echo a > {{output}}/a.txt\noutput:\n  file: a.txt\n  layout: lines\n',
    });
    const { manifest, checked } = await detectIn(dir);
    expect(manifest.scenarios).toEqual({
      pieces: ['app/\\[id\\]/**/*.stories.tsx'],
      flows: ['flows/(auth)/\\[step\\]/**/*.flow.yaml', 'src/\\{admin\\}/**/reach.ts'],
      calls: ['calls/v\\[1\\]/**/*.hurl'],
      files: ['report\\*s/**/*.rehearse.yaml'],
    });
    expect(checked.scenarios).toEqual({ piece: 1, flow: 2, call: 1, file: 1 });
  });
});

describe('rehearse init --detect, where it can’t run exactly what the script runs', () => {
  it('leaves out a dev server whose script fixes its port, and says why', async () => {
    const files = app({ predev: 'node gen.js', dev: 'prisma generate && next dev -p 3000' }, PNPM);
    const { out, manifest } = await detectIn(scratch(files));
    expect(manifest.services).toBeUndefined();
    expect(out.detected.findings).toContainEqual(
      expect.objectContaining({
        kind: 'service',
        written: false,
        why: expect.stringContaining('fixes its port (-p 3000)'),
        next: expect.stringContaining('Take the port out'),
      }),
    );
  });

  it.each(['vite --port 3000 --base $BASE', 'FOO=$BAR vite --port 3000'])(
    'never quotes the expansions of %s into words',
    async (dev) => {
      const { out, text } = await detectIn(scratch(app({ dev })));
      expect(text).not.toContain("'$");
      expect(kinds(out.detected.findings, false)).toEqual(['service']);
    },
  );

  it('runs a script with expansions as the script, untouched', async () => {
    const { manifest } = await detectIn(scratch(app({ dev: 'vite --base $BASE' })));
    expect(manifest.services).toEqual({
      web: expect.objectContaining({ up: 'npm run dev -- --port {{port}} --strictPort --host 127.0.0.1' }),
    });
  });

  it('keeps every step of a script that hands over to another, through the script itself', async () => {
    const files = app({ dev: 'prisma generate && pnpm run serve', serve: 'vite' }, PNPM);
    const { manifest } = await detectIn(scratch(files));
    expect(manifest.services).toEqual({
      web: expect.objectContaining({ up: 'pnpm run dev --port {{port}} --strictPort --host 127.0.0.1' }),
    });
  });

  it('leaves out a script that hands over through npm run without passing the port on', async () => {
    const files = app(
      { dev: 'prisma generate && npm run serve', serve: 'vite' },
      { 'package-lock.json': '{}\n' },
    );
    const { out, manifest } = await detectIn(scratch(files));
    expect(manifest.services).toBeUndefined();
    expect(out.detected.findings).toContainEqual(
      expect.objectContaining({ kind: 'service', why: expect.stringContaining('npm run serve') }),
    );
  });

  it.each([
    ['runs two commands at once', 'node api.js & vite', '(&)'],
    ['pipes its output on', 'vite | pino-pretty', '(|)'],
  ])('leaves out a dev script that %s', async (_, dev, said) => {
    const { out, manifest } = await detectIn(scratch(app({ dev })));
    expect(manifest.services).toBeUndefined();
    expect(out.detected.findings).toEqual([
      expect.objectContaining({ kind: 'service', written: false, why: expect.stringContaining(said) }),
    ]);
  });
});

describe('rehearse init --detect, with more than one lockfile', () => {
  const declaring = (manager: string | null) =>
    json({ name: 'app', private: true, ...(manager && { packageManager: manager }) });

  it('installs with the manager package.json names, and says which lockfile disagrees', async () => {
    const dir = scratch({ 'package.json': declaring('pnpm@10.0.0'), ...PNPM, 'package-lock.json': '{}\n' });
    const { out, manifest } = await detectIn(dir);
    expect(manifest.prepare).toBe('pnpm install --frozen-lockfile --prefer-offline');
    expect(out.detected.findings).toContainEqual(
      expect.objectContaining({
        kind: 'prepare',
        written: false,
        from: 'package-lock.json',
        why: expect.stringContaining('packageManager'),
      }),
    );
  });

  it('writes no install when the lockfiles disagree and nothing says which', async () => {
    const dir = scratch({ 'package.json': declaring(null), ...PNPM, 'yarn.lock': '__metadata:\n' });
    const { out, manifest } = await detectIn(dir);
    expect(manifest.prepare).toBeUndefined();
    expect(out.detected.findings).toEqual([
      expect.objectContaining({
        kind: 'prepare',
        written: false,
        from: 'pnpm-lock.yaml, yarn.lock',
        next: expect.stringContaining('packageManager'),
      }),
    ]);
  });

  it('writes no install when packageManager names a manager whose lockfile isn’t there', async () => {
    const dir = scratch({ 'package.json': declaring('yarn@4.5.0'), 'package-lock.json': '{}\n' });
    const { out, manifest } = await detectIn(dir);
    expect(manifest.prepare).toBeUndefined();
    expect(kinds(out.detected.findings, false)).toEqual(['prepare']);
  });

  it('reads Yarn 1 from the header of a lockfile of any size', async () => {
    const entry = '"left-pad@^1.0.0":\n  version "1.3.0"\n';
    const dir = scratch({
      'package.json': declaring(null),
      'yarn.lock': `# THIS IS AN AUTOGENERATED FILE. DO NOT EDIT THIS FILE DIRECTLY.\n# yarn lockfile v1\n\n\n${entry.repeat(20_000)}`,
    });
    const { manifest } = await detectIn(dir);
    expect(manifest.prepare).toBe('yarn install --frozen-lockfile');
  });
});

describe('rehearse init --detect, with odd names', () => {
  it('keeps a folder name with a newline in its value, and on one line in a comment', async () => {
    const dir = scratch({
      'we\nb/package.json': json({ name: 'web', private: true, scripts: { dev: 'vite' } }),
    });
    const { manifest, text } = await detectIn(dir);
    expect(manifest.services).toEqual({ 'we-b': expect.objectContaining({ cwd: 'we\nb' }) });
    expect(text).toContain("  # Detected from we\\u000ab/package.json: Vite's dev server.\n");
    const words = await cli(dir, 'init', '--detect', '--force');
    expect(words.text).toContain('(we\\u000ab/package.json)');
  });

  it('quotes the base branch in the commands it prints', async () => {
    const dir = committed(scratch({ 'a.txt': 'a\n' }));
    gitIn(dir, 'update-ref', 'refs/remotes/origin/a$b', 'HEAD');
    gitIn(dir, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/a$b');
    const { out, manifest } = await detectIn(dir);
    expect(manifest.base).toBe('a$b');
    expect(out.detected.next.at(-1)).toBe("rehearse compare --base 'origin/a$b'");
    expect((await cli(dir, 'init', '--detect', '--force')).text).toContain(
      "rehearse compare --base 'origin/a$b'",
    );
  });

  it('reads a package.json that starts with a byte order mark', async () => {
    const dir = scratch({ 'package.json': `﻿${json({ name: 'app', scripts: { dev: 'vite' } })}` });
    const { manifest } = await detectIn(dir);
    expect(manifest.services).toEqual({ web: expect.objectContaining({ port: 'auto' }) });
  });
});

describe('rehearse init --detect, with stories in several packages', () => {
  it('writes preview only when every story package has it at the same path', async () => {
    const dir = scratch({
      'package.json': json({ name: 'kit', private: true, workspaces: ['packages/*'] }),
      'packages/ui/package.json': json({ name: '@acme/ui', devDependencies: REACT_AND_VITE }),
      'packages/ui/.storybook/preview.tsx': 'export const parameters = {};\n',
      'packages/ui/src/Button.stories.tsx':
        "export default { title: 'Button' };\nexport const Primary = {};\n",
      'packages/charts/package.json': json({ name: '@acme/charts', devDependencies: REACT_AND_VITE }),
      'packages/charts/src/Bar.stories.tsx': "export default { title: 'Bar' };\nexport const Empty = {};\n",
    });
    const { out, manifest } = await detectIn(dir);
    expect(manifest.scenarios).toEqual({
      pieces: ['packages/charts/src/**/*.stories.tsx', 'packages/ui/src/**/*.stories.tsx'],
    });
    expect(out.detected.findings).toContainEqual(
      expect.objectContaining({
        kind: 'preview',
        written: false,
        from: 'packages/ui/.storybook/preview.tsx',
        why: expect.stringMatching(/packages\/ui.*packages\/charts/),
      }),
    );
  });
});

describe('rehearse init --detect, with scenarios that don’t read', () => {
  it('leaves out flows that don’t meet the flow schema', async () => {
    const dir = scratch({ 'flows/broken.flow.yaml': 'title: Not a flow\n' });
    const { out, manifest } = await detectIn(dir);
    expect(manifest.scenarios).toBeUndefined();
    expect(out.detected.findings).toEqual([
      expect.objectContaining({ kind: 'flows', written: false, from: 'flows/broken.flow.yaml' }),
    ]);
  });

  it('asks for people only for the tokens a call sends', async () => {
    const dir = scratch({
      'calls/items.hurl': '# Items\nGET {{host}}/items\nAuthorization: Bearer {{owner}}\nHTTP 200\n',
    });
    const { out } = await detectIn(dir);
    const next = out.detected.findings.find((f) => f.kind === 'calls')?.next ?? '';
    expect(next).toContain('They use {{owner}}:');
    expect(next).not.toContain('{{host}}');
  });
});
