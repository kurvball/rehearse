import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { keysFor, lookUp, storeOf, withoutKeys } from '../src/keys/index.ts';
import { manifestFrom } from '../src/manifest/index.ts';
import {
  bringDown,
  bringUp,
  envOf,
  handoverSettled,
  restart,
  runningServices,
} from '../src/services/index.ts';
import { cli, meets, scratch } from './helpers.ts';

const FAKES = path.resolve('test/fixtures/keys/bin');
const CLI = path.resolve('src/cli.ts');
const PAYMENTS = 'sk_test_payments_0123456789';
const CARRIER = 'carrier-sandbox-abcdef';

const SERVER = `const k = { payments: process.env.PAYMENTS_KEY ?? null, carrier: process.env.CARRIER_KEY ?? null };
console.log('starting with', k.payments, k.carrier);
if (process.argv[3] === 'fail') process.exit(3);
if (process.argv[3] === 'long') { console.log(k.payments + 'x'.repeat(390)); process.exit(3); }
require('node:http').createServer((q, r) => r.end(JSON.stringify(k))).listen(Number(process.argv[2]), '127.0.0.1');`;

const MANIFEST = `services:
  api:
    up: node server.cjs {{port}} {{world}}
    port: auto
    ready: http://127.0.0.1:{{port}}/
    keys: { PAYMENTS_KEY: payments, CARRIER_KEY: carrier }
keys:
  payments: op://Shop/Payments/test secret key
  carrier: { find: the carrier's developer page }
`;

let fake: string;
let path0: string | undefined;
const kept = () =>
  JSON.parse(readFileSync(fake, 'utf8')) as { kept: Record<string, string>; asked: string[] };

function given(refs: Record<string, string>, keptHere: Record<string, string>) {
  writeFileSync(fake, JSON.stringify({ refs, kept: keptHere, asked: [] }));
}

beforeEach(() => {
  fake = path.join(scratch(), 'keys.json');
  given({}, {});
  path0 = process.env.PATH;
  process.env.PATH = `${FAKES}${path.delimiter}${path0}`;
  process.env.FAKE_KEYS = fake;
});

afterEach(() => {
  process.env.PATH = path0;
  delete process.env.FAKE_KEYS;
});

function shop(manifest = MANIFEST) {
  const dir = scratch({ 'server.cjs': SERVER, 'rehearse.yaml': manifest });
  return { dir, m: manifestFrom(manifest, path.join(dir, 'rehearse.yaml')) };
}

const options = { world: null, real: new Set<string>(), vars: {} };

const everythingUnder = (dir: string): string =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => readFileSync(path.join(e.parentPath, e.name), 'utf8'))
    .join('\n');

describe('keys in the manifest', () => {
  it('are named once, with where each comes from, and given to services by name', () => {
    const { m } = shop();
    expect(m.keys).toEqual({
      payments: { name: 'payments', from: 'op://Shop/Payments/test secret key', find: null },
      carrier: { name: 'carrier', from: null, find: "the carrier's developer page" },
    });
    expect(m.services.api!.keys).toEqual({ PAYMENTS_KEY: 'payments', CARRIER_KEY: 'carrier' });
  });

  it('refuse a service key the manifest does not name, an env given twice, and a reference that is not op://', () => {
    expect(() => shop(MANIFEST.replace('CARRIER_KEY: carrier', 'CARRIER_KEY: shipping'))).toThrow(
      /rehearse.yaml:6: The key “shipping” isn't declared/,
    );
    expect(() => shop(MANIFEST.replace('    keys: {', '    env: { CARRIER_KEY: x }\n    keys: {'))).toThrow(
      /api gets CARRIER_KEY from both its env and its keys/,
    );
    expect(() => shop(MANIFEST.replace('op://Shop/Payments/test secret key', 'vault/Payments/key'))).toThrow(
      /rehearse.yaml:\d+: keys.payments doesn't have the form it needs \(\^op:/,
    );
    expect(() => shop(MANIFEST.replace('CARRIER_KEY: carrier', 'PORT: carrier'))).toThrow(
      /api gets PORT from both Rehearse and its keys/,
    );
    expect(() =>
      shop(`${MANIFEST}standins:\n  post: { replaces: The carrier, env: { CARRIER_KEY: fake } }\n`),
    ).toThrow(/api gets CARRIER_KEY from both the stand-in post and its keys/);
  });
});

describe('a service with keys', () => {
  it('gets each as it starts, and no file Rehearse keeps, nor its log, holds one', async () => {
    given({ 'op://Shop/Payments/test secret key': PAYMENTS }, { carrier: CARRIER });
    const { dir, m } = shop();
    const r = await bringUp(m, m.services.api!, dir, options);
    expect(await (await fetch(r.url!)).json()).toEqual({ payments: PAYMENTS, carrier: CARRIER });
    expect(r.env).not.toHaveProperty('PAYMENTS_KEY');
    expect(envOf(m, runningServices(dir)[0]!)).not.toHaveProperty('CARRIER_KEY');
    const files = everythingUnder(path.join(dir, '.rehearse'));
    expect(files).toContain('starting with');
    expect(files).not.toContain(PAYMENTS);
    expect(files).not.toContain(CARRIER);
    expect(withoutKeys(`paid with ${PAYMENTS}`)).toBe('paid with {{key:payments}}');
    await bringDown(m, r);
  });

  it('is not started when a key is missing, and says how to add it', async () => {
    given({ 'op://Shop/Payments/test secret key': PAYMENTS }, {});
    const { dir, m } = shop();
    await expect(bringUp(m, m.services.api!, dir, options)).rejects.toMatchObject({
      code: 'no_key',
      says: "api needs the key carrier. It isn't kept on this computer: add it with `rehearse keys add carrier`. Where to find it: the carrier's developer page",
    });
    expect(runningServices(dir)).toEqual([]);
    expect(existsSync(path.join(dir, '.rehearse', 'scratch'))).toBe(false);
  });

  it('is refused a key that looks live, or is too short, and a live reference is never read', async () => {
    given({ 'op://Shop/Payments/test secret key': 'sk_live_0123456789' }, { carrier: CARRIER });
    const { dir, m } = shop();
    await expect(bringUp(m, m.services.api!, dir, options)).rejects.toMatchObject({ code: 'live_key' });
    given({ 'op://Shop/Payments/test secret key': 'short' }, { carrier: CARRIER });
    await expect(bringUp(m, m.services.api!, dir, options)).rejects.toThrow(
      /api needs the key payments\. It's 5 characters, and a key has at least 8/,
    );
    const live = shop(MANIFEST.replace('test secret key', 'live secret key'));
    await expect(bringUp(live.m, live.m.services.api!, live.dir, options)).rejects.toMatchObject({
      code: 'live_key',
    });
    expect(kept().asked.filter((a) => a.includes('live secret key'))).toEqual([]);
  });

  it('keeps it out of what Rehearse says when the service stops before it is ready', async () => {
    given({ 'op://Shop/Payments/test secret key': PAYMENTS }, { carrier: CARRIER });
    const { dir, m } = shop();
    const failing = bringUp(m, m.services.api!, dir, { ...options, world: 'fail' });
    await expect(failing).rejects.toThrow(/starting with \{\{key:payments\}\} \{\{key:carrier\}\}/);
    expect(everythingUnder(path.join(dir, '.rehearse'))).not.toContain(PAYMENTS);
  });

  it('says when the password manager is not installed', async () => {
    const bin = scratch();
    symlinkSync(process.execPath, path.join(bin, 'node'));
    process.env.PATH = bin;
    const look = await lookUp({ name: 'payments', from: 'op://Shop/Payments/test secret key', find: null });
    expect(look).toMatchObject({ state: 'unreadable', value: null });
    expect(look.says).toContain("1Password's `op`, which isn't installed here");
  });
});

describe('keys, wherever the service runs', () => {
  const fresh = (word: string) => `sk_test_${word}_${process.pid}_${Date.now()}`;

  it('are known to a process that finds the service already up, so it keeps them out too', async () => {
    const payments = fresh('adopted');
    given({ 'op://Shop/Payments/test secret key': payments }, { carrier: fresh('carrier') });
    const { dir, m } = shop();
    const up = spawnSync(process.execPath, [CLI, 'up', '--json'], {
      cwd: dir,
      env: { ...process.env, REHEARSE_MANIFEST: '' },
    });
    expect(up.status).toBe(0);
    expect(withoutKeys(payments)).toBe(payments);
    const r = await bringUp(m, m.services.api!, dir, options);
    expect(withoutKeys(`paid with ${payments}`)).toBe('paid with {{key:payments}}');
    await bringDown(m, r);
  });

  it('are kept out of what the log says, even when the end of the log cuts through one', async () => {
    const payments = fresh('cut');
    given({ 'op://Shop/Payments/test secret key': payments }, { carrier: fresh('carrier') });
    const { dir, m } = shop();
    const failing = bringUp(m, m.services.api!, dir, { ...options, world: 'long' });
    const error = (await failing.catch((e: unknown) => e)) as Error;
    expect(error.message).toContain('payments}}xxx');
    expect(error.message).not.toContain(payments.slice(-8));
  });

  it("reach only up: not its ready command or its down; and its up again when it's restarted", async () => {
    given({ 'op://Shop/Payments/test secret key': PAYMENTS }, { carrier: CARRIER });
    const { dir, m } = shop(`services:
  d:
    up: sh -c 'echo "$PAYMENTS_KEY" > "$STATE/given"'
    ready: { command: 'test -z "$PAYMENTS_KEY" && test -f "$STATE/given"' }
    down: sh -c 'echo "[$PAYMENTS_KEY]" > "{{checkout}}/down-saw"; rm -f "$STATE/given"'
    env: { STATE: '{{scratch}}' }
    timeout: 5
    keys: { PAYMENTS_KEY: payments }
keys:
  payments: op://Shop/Payments/test secret key
`);
    const r = await bringUp(m, m.services.d!, dir, options);
    await handoverSettled(r);
    expect(readFileSync(path.join(r.scratch!, 'given'), 'utf8').trim()).toBe(PAYMENTS);
    expect(await restart(m, runningServices(dir)[0]!)).toBeNull();
    expect(readFileSync(path.join(dir, 'down-saw'), 'utf8').trim()).toBe('[]');
    expect(readFileSync(path.join(r.scratch!, 'given'), 'utf8').trim()).toBe(PAYMENTS);
    expect(everythingUnder(path.join(dir, '.rehearse', 'logs'))).not.toContain(PAYMENTS);
    await bringDown(m, r);
  });

  it('are kept out of an observation of a page that shows one', async () => {
    const payments = fresh('observed');
    given({ 'op://Shop/Payments/test secret key': payments }, { carrier: fresh('carrier') });
    const { dir } = shop(`${MANIFEST}scenarios:\n  calls: ['*.hurl']\n`);
    writeFileSync(path.join(dir, 'keys.hurl'), '# The API says what it was given\nGET {{api}}/\nHTTP 200\n');
    const ran = await cli(dir, 'run', 'keys.hurl#The API says what it was given', '--json');
    expect(ran.code).toBe(0);
    expect(JSON.stringify(ran.json)).toContain('{{key:payments}}');
    expect(JSON.stringify(ran.json)).not.toContain(payments);
    expect(everythingUnder(path.join(dir, '.rehearse'))).not.toContain(payments);
  });
});

describe("this computer's key store", () => {
  it('is the keychain on a Mac, under rehearse and the key’s name', async () => {
    const keychain = storeOf('darwin');
    expect(await keychain.read('carrier')).toBeNull();
    await keychain.keep('carrier', CARRIER);
    expect(await keychain.read('carrier')).toBe(CARRIER);
    expect(kept().asked).toEqual([
      'security find-generic-password rehearse carrier',
      'security add-generic-password rehearse carrier',
      'security find-generic-password rehearse carrier',
    ]);
  });

  it('is the Secret Service on Linux', async () => {
    const service = storeOf('linux');
    await service.keep('carrier', CARRIER);
    expect(await service.read('carrier')).toBe(CARRIER);
    expect(kept().kept).toEqual({ carrier: CARRIER });
  });

  it.runIf(process.platform === 'win32')('is Credential Manager on Windows', async () => {
    const manager = storeOf('win32');
    const name = `rehearse-test-${process.pid}`;
    expect(await manager.read(name)).toBeNull();
    await manager.keep(name, CARRIER);
    expect(await manager.read(name)).toBe(CARRIER);
  });
});

describe('rehearse keys', () => {
  it('lists each key, where it comes from and who gets it, and checks each when asked', async () => {
    given({ 'op://Shop/Payments/test secret key': PAYMENTS }, {});
    const { dir } = shop();
    const listed = await cli(dir, 'keys', '--json');
    meets('keys', listed.json);
    expect(listed.json).toMatchObject({
      keys: [
        {
          name: 'payments',
          from: 'op://Shop/Payments/test secret key',
          services: [{ service: 'api', env: 'PAYMENTS_KEY' }],
        },
        { name: 'carrier', from: null },
      ],
    });
    expect(JSON.stringify(listed.json)).not.toContain('state');
    const checked = await cli(dir, 'keys', '--check', '--json');
    meets('keys', checked.json);
    expect(checked.code).toBe(1);
    expect((checked.json as { keys: { state: string }[] }).keys.map((k) => k.state)).toEqual([
      'found',
      'missing',
    ]);
    expect(JSON.stringify(checked.json)).not.toContain(PAYMENTS);
  });

  it('adds a key to this computer from what is typed or piped, and refuses one that looks live', () => {
    const { dir } = shop();
    const env = { ...process.env, REHEARSE_MANIFEST: '' };
    const add = (value: string) =>
      spawnSync(process.execPath, [CLI, 'keys', 'add', 'carrier', '--json'], {
        cwd: dir,
        env,
        input: `${value}\n`,
      });
    const added = add(CARRIER);
    expect(added.status).toBe(0);
    meets('keys', JSON.parse(String(added.stdout)));
    expect(String(added.stdout)).not.toContain(CARRIER);
    expect(kept().kept).toEqual({ carrier: CARRIER });
    const spaced = add('carrier key with spaces');
    expect(spaced.status).toBe(1);
    expect(JSON.parse(String(spaced.stdout))).toMatchObject({ error: { code: 'key' } });
    const live = add('carrier_live_0123456789');
    expect(live.status).toBe(1);
    expect(JSON.parse(String(live.stdout))).toMatchObject({ error: { code: 'live_key' } });
    expect(kept().kept).toEqual({ carrier: CARRIER });
    const fromManager = spawnSync(process.execPath, [CLI, 'keys', 'add', 'payments', '--json'], {
      cwd: dir,
      env,
      input: `${PAYMENTS}\n`,
    });
    expect(fromManager.status).toBe(2);
    expect(String(fromManager.stdout)).toContain('add or change it there');
  });
});

describe('keysFor', () => {
  it('gives nothing to a service with no keys, without asking anyone', async () => {
    const { m } = shop(`services:\n  web: { up: 'true' }\n`);
    expect(await keysFor(m, m.services.web!)).toEqual({});
    expect(kept().asked).toEqual([]);
  });
});
