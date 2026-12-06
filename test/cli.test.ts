import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { errorText } from '../src/errors.ts';
import { PACKAGE_ROOT } from '../src/version.ts';
import { cli, meets, scratch } from './helpers.ts';

const SIGN_IN = `process.stdout.write(JSON.stringify({ people: { owner: { token: 'tok-owner-abcdef', membershipId: 'm1' } }, variables: { organization: 'o1' } }))`;

describe('what an error says', () => {
  it('says the first line of whatever was thrown, so a stack never reaches a page', () => {
    const thrown = new Error('The stage stopped.\n    at serve (stage.ts:1:1)');
    expect(errorText(thrown)).toBe('The stage stopped.');
    expect(errorText(thrown.stack)).toBe('Error: The stage stopped.');
    expect(errorText(new TypeError(''))).toBe('TypeError');
    expect(errorText('Not a number')).toBe('Not a number');
  });
});

describe('the first commands', () => {
  it('init writes a manifest that check reads, and refuses to overwrite it', async () => {
    const dir = scratch();
    expect((await cli(dir, 'init')).code).toBe(0);
    expect(readFileSync(path.join(dir, 'rehearse.yaml'), 'utf8')).toContain('services:');
    const checked = await cli(dir, 'check', '--json');
    expect(checked.code).toBe(0);
    expect(checked.json).toMatchObject({ v: 1, ok: true, services: 1 });
    meets('check', checked.json);
    expect((await cli(dir, 'init')).code).toBe(1);
    const again = await cli(dir, 'init', '--force', '--json');
    meets('init', again.json);
    expect(again.json).toMatchObject({ replaced: true });
  });

  it('services --json meets its schema', async () => {
    const dir = scratch({
      'rehearse.yaml':
        'services:\n  api:\n    up: node serve.js --port {{port}}\n    port: auto\n    ready: http://127.0.0.1:{{port}}/health\n',
    });
    const out = await cli(dir, 'services', '--json');
    expect(out.code).toBe(0);
    meets('services', out.json);
    expect(out.json).toMatchObject({
      services: [{ name: 'api', running: [], ready: { http: 'http://127.0.0.1:{{port}}/health' } }],
    });
  });

  it('people prints tokens only with --json, in the sign-in shape', async () => {
    const dir = scratch({
      'rehearse.yaml': `signIn: node signin.mjs\npeople:\n  owner: { default: true, describe: The owner }\n  member: { real: stand-in }\n`,
      'signin.mjs': SIGN_IN,
    });
    const asJson = await cli(dir, 'people', '--json');
    meets('people', asJson.json);
    expect(asJson.json).toEqual({
      v: 1,
      people: { owner: { token: 'tok-owner-abcdef', membershipId: 'm1' } },
      variables: { organization: 'o1', owner_membershipId: 'm1' },
      about: {
        owner: { real: 'local', default: true, describe: 'The owner', signedIn: true },
        member: { real: 'stand-in', default: false, describe: null, signedIn: false },
      },
      signedIn: true,
      said: null,
    });
    const asWords = await cli(dir, 'people');
    expect(asWords.text).not.toContain('tok-owner-abcdef');
    expect(asWords.text).toContain('hidden');
  });

  it('people says why there are no tokens when the sign-in’s service is down', async () => {
    const dir = scratch({
      'rehearse.yaml':
        'services:\n  api: { up: x }\nsignIn: { command: node s.mjs, service: api }\npeople:\n  owner: {}\n',
    });
    const out = await cli(dir, 'people', '--json');
    meets('people', out.json);
    expect(out.json).toMatchObject({ signedIn: false, said: expect.stringContaining('rehearse up api') });
  });

  it('worlds --json gives each world its chain', async () => {
    const dir = scratch({
      'rehearse.yaml':
        'worlds:\n  empty: {}\n  one-org: { extends: empty, default: true }\n  crowded: { extends: one-org }\n',
    });
    const out = await cli(dir, 'worlds', '--json');
    meets('worlds', out.json);
    expect(
      (out.json as { worlds: { name: string; chain: string[] }[] }).worlds.find((w) => w.name === 'crowded')!
        .chain,
    ).toEqual(['empty', 'one-org', 'crowded']);
  });

  it('refuses with the error schema, and exits 2 for usage', async () => {
    const dir = scratch({ 'rehearse.yaml': 'servics: {}\n' });
    const bad = await cli(dir, 'services', '--json');
    expect(bad.code).toBe(1);
    meets('error', bad.json);
    expect(bad.json).toMatchObject({ error: { code: 'manifest', line: 1 } });
    const usage = await cli(dir, 'services', '--nope', '--json');
    expect(usage.code).toBe(2);
    meets('error', usage.json);
  });

  it('validate checks a file against a schema, with lines', async () => {
    const dir = scratch({ 'bad.yaml': 'v: 1\nworlds:\n  - name: x\n    chain: x\n' });
    const out = await cli(dir, 'validate', 'worlds', 'bad.yaml', '--json');
    expect(out.code).toBe(1);
    meets('validate', out.json);
    expect(out.json).toMatchObject({ ok: false });
    expect((out.json as { errors: { line?: number; at: string }[] }).errors).toContainEqual(
      expect.objectContaining({ line: 4, at: 'worlds[0].chain' }),
    );
    expect((await cli(dir, 'validate', 'nope')).code).toBe(2);
  });

  it('keeps --json a flag when -- ends the flags, so every word after it is a word', async () => {
    const dir = scratch({ 'rehearse.yaml': 'base: main\n' });
    const out = await cli(dir, 'list', '--affected', '--json', '--', '--a-file.ts');
    meets('list', out.json);
    expect((out.json as { files: string[] }).files).toEqual(['--a-file.ts']);
  });

  it('answers --json alone with its usage', async () => {
    expect((await cli(scratch(), '--json')).json).toMatchObject({
      v: 1,
      usage: expect.stringContaining('Usage'),
    });
  });

  it('says when there is no manifest', async () => {
    const out = await cli(scratch(), 'worlds', '--json');
    expect(out.json).toMatchObject({ error: { code: 'no_manifest' } });
  });
});

describe('what the reference pages found', () => {
  it('drive stop with nothing driven is done, and a step it can’t read still names its command', async () => {
    const dir = scratch({ 'rehearse.yaml': 'base: main\n' });
    const stop = await cli(dir, 'drive', 'stop', '--json');
    meets('drive', stop.json);
    expect(stop.json).toMatchObject({ ok: true, command: 'stop', driver: null });
    expect(stop.code).toBe(0);
    const key = await cli(dir, 'drive', 'key', 'Ctrl+k', '--json');
    meets('drive', key.json);
    expect(key.json).toMatchObject({ ok: false, command: 'key', failure: 'usage' });
    expect((await cli(dir, 'drive', 'start', '--scheme', 'dim', '--json')).json).toMatchObject({
      ok: false,
      command: 'start',
      says: '`--scheme` is light or dark.',
    });
  });

  it('says every type a field may take', async () => {
    const dir = scratch({ 'rehearse.yaml': 'services:\n  api:\n    up: node x.mjs\n    env: { A: [1] }\n' });
    const out = (await cli(dir, 'check', '--json')).json as { error: { says: string } };
    expect(out.error.says).toContain('should be string or number or boolean.');
  });
});

describe('where Rehearse is installed', () => {
  it('is the folder that holds its package.json, schema/ and skill/', () => {
    for (const held of ['package.json', 'schema/v1', 'skill/rehearse/SKILL.md'])
      expect(existsSync(path.join(PACKAGE_ROOT, held)), held).toBe(true);
  });
});

describe('rehearse up', () => {
  it('builds its world as runs do, so the world’s add gets $REHEARSE_URL', async () => {
    const dir = scratch({
      'server.cjs': `require('node:http').createServer((q, r) => r.end('ok')).listen(Number(process.argv[2]), '127.0.0.1');`,
      'rehearse.yaml': `services:\n  api:\n    up: node server.cjs {{port}}\n    port: auto\n    ready: http://127.0.0.1:{{port}}/\nworlds:\n  stocked: { default: true, add: 'echo "$REHEARSE_URL" > url' }\n`,
    });
    const up = await cli(dir, 'up', '--json');
    try {
      expect(up.code).toBe(0);
      meets('up', up.json);
      const { url } = (up.json as { services: { url: string }[] }).services[0]!;
      expect(readFileSync(path.join(dir, 'url'), 'utf8').trim()).toBe(url);
    } finally {
      await cli(dir, 'down', '--json');
    }
  });
});
