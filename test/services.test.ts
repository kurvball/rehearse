import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { manifestFrom } from '../src/manifest/index.ts';
import { runningServices, bringDown, bringUp, envOf, liveServices, stateDir } from '../src/services/index.ts';
import { scratch } from './helpers.ts';

const SERVER = `require('node:fs').writeFileSync('pid', String(process.pid)); require('node:http').createServer((q, r) => r.end(JSON.stringify({ state: process.env.STATE_DIR, ai: process.env.AI ?? null }))).listen(Number(process.argv[2]), '127.0.0.1'); console.log('listening');`;

const KILL_WHAT_PID_NAMES = `node -e "process.kill(Number(require('fs').readFileSync('pid', 'utf8')))"`;

function setup(manifest: string) {
  const dir = scratch({ 'server.cjs': SERVER, 'rehearse.yaml': manifest });
  return {
    dir,
    m: manifestFrom(readFileSync(path.join(dir, 'rehearse.yaml'), 'utf8'), path.join(dir, 'rehearse.yaml')),
  };
}

const options = { world: null, real: new Set<string>(), vars: {} };

describe('services', () => {
  it('come up on a free port, isolated, with their stand-ins, and go down', async () => {
    const { dir, m } = setup(
      'services:\n  api:\n    up: node server.cjs {{port}}\n    port: auto\n    ready: http://127.0.0.1:{{port}}/\n    isolate: { env: STATE_DIR }\nstandins:\n  ai: { replaces: The model, env: { AI: fake }, real: { env: { AI: real } } }\n',
    );
    const r = await bringUp(m, m.services.api!, dir, options);
    const said = (await (await fetch(r.url!)).json()) as { state: string; ai: string };
    expect(said.ai).toBe('fake');
    expect(said.state).toBe(r.scratch);
    expect(existsSync(r.scratch!)).toBe(true);
    expect(runningServices(dir).map((x) => x.name)).toEqual(['api']);
    await bringDown(m, r);
    expect(runningServices(dir)).toEqual([]);
    expect(existsSync(r.scratch!)).toBe(false);
    const real = await bringUp(m, m.services.api!, dir, { ...options, real: new Set(['ai']) });
    expect(((await (await fetch(real.url!)).json()) as { ai: string }).ai).toBe('real');
    expect(real.standins).toEqual(['ai:real']);
    await bringDown(m, real);
  });

  it('are ready when their log says so', async () => {
    const { dir, m } = setup(
      'services:\n  api:\n    up: node server.cjs {{port}}\n    port: auto\n    ready: { log: listening }\n',
    );
    const r = await bringUp(m, m.services.api!, dir, options);
    expect(r.port).toBeGreaterThan(0);
    await bringDown(m, r);
  });

  it('say why when they stop before they are ready, with their log', async () => {
    const { dir, m } = setup(
      'services:\n  api:\n    up: node -e "console.error(\'no database\'); process.exit(3)"\n    port: auto\n',
    );
    await expect(bringUp(m, m.services.api!, dir, options)).rejects.toThrow(
      /stopped before it was ready \(exit 3\): no database/,
    );
  });

  it('say why when they aren’t ready in time', async () => {
    const { dir, m } = setup(
      'services:\n  api:\n    up: node -e "setTimeout(() => {}, 60000)"\n    ready: { command: "false" }\n    timeout: 1\n',
    );
    await expect(bringUp(m, m.services.api!, dir, options)).rejects.toThrow(/wasn't ready after 1 seconds/);
  });

  it('may start a daemon and exit, then be stopped by their down command', async () => {
    const { dir, m } = setup(
      `services:\n  d:\n    up: sh -c 'node server.cjs {{port}} > /dev/null 2>&1 &'\n    port: auto\n    down: ${KILL_WHAT_PID_NAMES}\n`,
    );
    writeFileSync(path.join(dir, 'pid'), '');
    const r = await bringUp(m, m.services.d!, dir, options);
    expect((await fetch(r.url!)).status).toBe(200);
    expect(runningServices(dir).map((x) => [x.name, x.daemon])).toEqual([['d', true]]);
    await bringDown(m, r);
    await expect(fetch(r.url!)).rejects.toThrow();
  });

  it('refuse a real dependency the manifest can’t give', async () => {
    const { dir, m } = setup('services:\n  api: { up: x }\nstandins:\n  ai: { replaces: The model }\n');
    await expect(bringUp(m, m.services.api!, dir, { ...options, real: new Set(['ai']) })).rejects.toThrow(
      /has no real one/,
    );
  });
});

describe('a service whose process is gone', () => {
  it('is asked again before it is used, and forgotten when it doesn’t answer', async () => {
    const { dir, m } = setup(
      `services:\n  d:\n    up: sh -c 'node server.cjs {{port}} > /dev/null 2>&1 &'\n    port: auto\n    ready: http://127.0.0.1:{{port}}/\n    down: ${KILL_WHAT_PID_NAMES} || true\n`,
    );
    writeFileSync(path.join(dir, 'pid'), '');
    const r = await bringUp(m, m.services.d!, dir, options);
    expect((await liveServices(m, dir)).map((x) => x.name)).toEqual(['d']);
    process.kill(Number(readFileSync(path.join(dir, 'pid'), 'utf8')), 'SIGKILL');
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await liveServices(m, dir)).toEqual([]);
    expect(runningServices(dir)).toEqual([]);
    const again = await bringUp(m, m.services.d!, dir, options);
    expect(again.port).not.toBe(r.port);
    await bringDown(m, again);
  });
});

describe('a daemon whose readiness needs its own environment', () => {
  it('is asked with that environment, so it is still known after its start command ends', async () => {
    const dir = scratch({
      'rehearse.yaml': `services:\n  d:\n    up: sh -c 'echo up > "$STATE/ready"'\n    ready: { command: 'test -f "$STATE/ready"' }\n    env: { STATE: '{{scratch}}' }\n    down: rm -f "$STATE/ready"\n`,
    });
    const m = manifestFrom(
      readFileSync(path.join(dir, 'rehearse.yaml'), 'utf8'),
      path.join(dir, 'rehearse.yaml'),
    );
    const r = await bringUp(m, m.services.d!, dir, options);
    expect((await liveServices(m, dir)).map((x) => x.name)).toEqual(['d']);
    await bringDown(m, r);
    expect(runningServices(dir)).toEqual([]);
  });
});

describe('the services Rehearse remembers', () => {
  it('keep a daemon or a service with its own down after its pid is gone, but not one still starting', () => {
    const dir = scratch();
    const gone = spawnSync(process.execPath, ['-e', '']).pid;
    const registry = path.join(stateDir(dir), 'services');
    mkdirSync(registry, { recursive: true });
    const entries = {
      daemon: { daemon: true },
      stoppable: { down: 'kill it' },
      starting: { daemon: true, down: 'kill it', starting: true },
      gone: {},
    };
    for (const [name, more] of Object.entries(entries))
      writeFileSync(
        path.join(registry, `${name}.json`),
        JSON.stringify({
          name,
          checkout: dir,
          pid: gone,
          port: null,
          url: null,
          since: '2026-01-15T12:00:00.000Z',
          down: null,
          scratch: null,
          standins: [],
          ...more,
        }),
      );
    expect(runningServices(dir).map((r) => r.name)).toEqual(['daemon', 'stoppable']);
    expect(existsSync(path.join(registry, 'starting.json'))).toBe(false);
    expect(existsSync(path.join(registry, 'gone.json'))).toBe(false);
  });
});

describe("a service's environment", () => {
  const registryOf = (dir: string) => path.join(stateDir(dir), 'services');
  const onDisk = (dir: string) =>
    readdirSync(registryOf(dir)).map((f) => readFileSync(path.join(registryOf(dir), f), 'utf8'));

  it('stays out of the files Rehearse keeps, and is built again from the manifest in another process', async () => {
    const dir = scratch({
      'rehearse.yaml': `services:\n  d:\n    up: sh -c 'echo up > "$STATE/ready"'\n    ready: { command: 'test -f "$STATE/ready"' }\n    env: { STATE: '{{scratch}}', TOKEN: token-kept-off-disk, AT: '{{web_url}}' }\n    down: sh -c 'echo "$TOKEN $AI $AT" > "{{checkout}}/down-saw"'\nstandins:\n  ai: { replaces: The model, env: { AI: fake }, real: { env: { AI: real-model } } }\n`,
    });
    const m = manifestFrom(
      readFileSync(path.join(dir, 'rehearse.yaml'), 'utf8'),
      path.join(dir, 'rehearse.yaml'),
    );
    const r = await bringUp(m, m.services.d!, dir, {
      ...options,
      real: new Set(['ai']),
      vars: { web_url: 'http://127.0.0.1:4000' },
    });
    expect(r.env?.TOKEN).toBe('token-kept-off-disk');
    const files = onDisk(dir);
    expect(files.join('')).not.toContain('token-kept-off-disk');
    expect(files.join('')).not.toContain('real-model');
    const fromDisk = runningServices(dir)[0]!;
    expect(fromDisk.env).toBeUndefined();
    expect(envOf(m, fromDisk)).toEqual(r.env);
    expect((await liveServices(m, dir)).map((x) => x.name)).toEqual(['d']);
    await bringDown(m, fromDisk);
    expect(readFileSync(path.join(dir, 'down-saw'), 'utf8').trim()).toBe(
      'token-kept-off-disk real-model http://127.0.0.1:4000',
    );
    expect(runningServices(dir)).toEqual([]);
  });

  it('is the one an earlier version wrote, while its file holds one', async () => {
    const dir = scratch();
    const m = manifestFrom('services: {}\n', path.join(dir, 'rehearse.yaml'));
    mkdirSync(registryOf(dir), { recursive: true });
    const gone = spawnSync(process.execPath, ['-e', '']).pid!;
    const entry = (name: string, more: object) =>
      writeFileSync(
        path.join(registryOf(dir), `${name}.json`),
        JSON.stringify({
          name,
          checkout: dir,
          pid: gone,
          port: 4100,
          url: null,
          since: '2026-01-15T12:00:00.000Z',
          down: `sh -c 'echo "$TOKEN $PORT" > "${dir}/${name}-saw"'`,
          scratch: null,
          standins: [],
          ...more,
        }),
      );
    entry('before', { env: { TOKEN: 'from-before', PORT: '4100' } });
    entry('removed', {});
    const [before, removed] = runningServices(dir);
    expect(before?.env).toEqual({ TOKEN: 'from-before', PORT: '4100' });
    await bringDown(m, before!);
    await bringDown(m, removed!);
    expect(readFileSync(path.join(dir, 'before-saw'), 'utf8').trim()).toBe('from-before 4100');
    expect(readFileSync(path.join(dir, 'removed-saw'), 'utf8').trim()).toBe('4100');
  });
});
