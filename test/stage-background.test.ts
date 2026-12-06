import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, linkSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadManifest } from '../src/manifest/index.ts';
import { alive, runningServices } from '../src/services/index.ts';
import { STARTED_FOR, stageDown, stageState, stageUp } from '../src/stage/index.ts';
import { cli, meets, scratch, shop } from './helpers.ts';

const ROOT = path.join(import.meta.dirname, '..');
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const stopAsked = (url: string, headers: Record<string, string>) =>
  fetch(new URL('/api/stop', url), {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: '{}',
  }).then((r) => r.status);

const PREPARE_TAKES_MS = 8_000;

function slowToStart(dir: string) {
  const aside = scratch({});
  const script = path.join(aside, 'prepare.mjs');
  const pidFile = path.join(aside, 'prepare.pid');
  writeFileSync(
    script,
    `import { writeFileSync } from 'node:fs';\nwriteFileSync(process.argv[2], String(process.pid));\nsetTimeout(() => {}, ${PREPARE_TAKES_MS});\n`,
  );
  const file = path.join(dir, 'rehearse.yaml');
  appendFileSync(file, `prepare: node ${script} ${pidFile}\n`);
  const preparedBy = (): number | null => {
    try {
      return Number(readFileSync(pidFile, 'utf8')) || null;
    } catch {
      return null;
    }
  };
  return { manifest: loadManifest(file), preparedBy };
}

async function until(holds: () => boolean, ms = 30_000): Promise<void> {
  const begun = Date.now();
  while (!holds()) {
    if (Date.now() - begun > ms) throw new Error(`Still waiting after ${ms} ms.`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

beforeAll(() => {
  if (!existsSync(path.join(ROOT, 'dist', 'stage', 'client', 'main.js')))
    execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build.mjs')], { stdio: 'ignore' });
});

describe('a stage in the background', () => {
  it('starts, says where it is, refuses a second, and stops with the services it brought up', async () => {
    const dir = shop();
    const none = await cli(dir, 'stage', 'status', '--json');
    meets('stage-state', none.json);
    expect(none.json).toEqual({ v: 1, step: 'status', running: false, stage: null });
    expect((await cli(dir, 'stage', 'stop', '--json')).json).toEqual({
      v: 1,
      step: 'stop',
      running: false,
      stage: null,
    });

    const started = await cli(dir, 'stage', 'start', '--base', 'main', '--json');
    meets('stage-state', started.json);
    const said = started.json as Record<string, unknown>;
    const up = (said as { stage: { url: string; pid: number; port: number } }).stage;
    try {
      expect(started.json).toMatchObject({
        step: 'start',
        running: true,
        stage: {
          url: `http://127.0.0.1:${up.port}/`,
          since: expect.stringMatching(ISO),
          base: 'main',
          head: null,
        },
      });
      expect(up.pid).not.toBe(process.pid);
      expect((await fetch(new URL('/api/index', up.url))).status).toBe(200);
      expect((await cli(dir, 'stage', 'status', '--json')).json).toEqual({ ...said, step: 'status' });
      expect((await cli(dir, 'stage', 'start', '--json')).json).toMatchObject({
        ok: false,
        error: { code: 'usage', says: expect.stringContaining('rehearse stage stop') },
      });
      const sent = await fetch(new URL('/api/send', up.url), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          side: 'head',
          text: 'GET {{api}}/items/count\nAuthorization: Bearer {{owner}}\nHTTP 200\n',
        }),
      });
      expect(((await sent.json()) as { status: number }).status).toBe(200);
      expect(runningServices(dir).length).toBeGreaterThan(0);
    } finally {
      const stopped = await cli(dir, 'stage', 'stop', '--json');
      meets('stage-state', stopped.json);
      expect(stopped.json).toEqual({ ...said, step: 'stop', running: false });
    }
    expect(alive(up.pid)).toBe(false);
    expect(runningServices(dir)).toEqual([]);
    expect(JSON.parse(readFileSync(path.join(dir, '.rehearse', 'stage.json'), 'utf8'))).toEqual({});
    expect((await cli(dir, 'stage', 'status', '--json')).json).toMatchObject({ running: false, stage: null });
  }, 120_000);

  it('stops only when Rehearse asks it to, with the secret its stage.json keeps', async () => {
    const dir = shop();
    const m = loadManifest(path.join(dir, 'rehearse.yaml'));
    const up = (await stageUp({ manifest: m, cwd: dir })).stage!;
    try {
      expect(await stopAsked(up.url, {})).toBe(403);
      expect(await stopAsked(up.url, { 'x-rehearse-stage': 'a guess' })).toBe(403);
      expect(await stopAsked(up.url, { 'x-rehearse-stage': 'a guess', origin: 'https://example.com' })).toBe(
        403,
      );
      for (const kept of [
        path.join(dir, '.rehearse', 'stage.json'),
        path.join(dir, '.rehearse', 'try', 'trying.json'),
      ]) {
        mkdirSync(path.dirname(kept), { recursive: true });
        if (!existsSync(kept)) writeFileSync(kept, '{"secret":"kept"}');
        expect((await fetch(new URL(`/files?path=${encodeURIComponent(kept)}`, up.url))).status).toBe(404);
      }
      const another = path.join(dir, '.rehearse', 'runs', 'another-name.json');
      mkdirSync(path.dirname(another), { recursive: true });
      linkSync(path.join(dir, '.rehearse', 'stage.json'), another);
      expect((await fetch(new URL(`/files?path=${encodeURIComponent(another)}`, up.url))).status).toBe(404);
      expect((await stageState(m)).stage).toEqual(up);
    } finally {
      expect(await stageDown(m)).toEqual({ v: 1, step: 'stop', running: false, stage: up });
    }
    expect(alive(up.pid)).toBe(false);
  }, 120_000);

  it('never takes another repository’s stage, or a live process that isn’t its stage, for its own', async () => {
    const dir = shop();
    const m = loadManifest(path.join(dir, 'rehearse.yaml'));
    const up = (await stageUp({ manifest: m, cwd: dir })).stage!;
    const other = shop();
    const n = loadManifest(path.join(other, 'rehearse.yaml'));
    try {
      const stale = { url: up.url, port: up.port, pid: process.pid, secret: 'not its own' };
      mkdirSync(path.join(other, '.rehearse'), { recursive: true });
      writeFileSync(path.join(other, '.rehearse', 'stage.json'), JSON.stringify(stale));
      expect(await stageState(n)).toEqual({ v: 1, step: 'status', running: false, stage: null });
      expect(await stageDown(n)).toEqual({ v: 1, step: 'stop', running: false, stage: null });
      expect(alive(up.pid)).toBe(true);
      expect((await stageState(m)).stage).toEqual(up);
    } finally {
      await stageDown(m);
    }
  }, 120_000);

  it('takes over a claim to start that nobody holds any more', async () => {
    const dir = shop();
    const m = loadManifest(path.join(dir, 'rehearse.yaml'));
    const gone = spawnSync(process.execPath, ['-e', '']).pid!;
    const claim = path.join(dir, '.rehearse', 'stage-starting.json');
    mkdirSync(path.dirname(claim), { recursive: true });
    writeFileSync(claim, JSON.stringify({ by: gone, stage: null, since: Date.now() }));
    try {
      expect(await stageUp({ manifest: m, cwd: dir })).toMatchObject({ running: true });
      expect(existsSync(claim)).toBe(false);
    } finally {
      await stageDown(m);
    }
    writeFileSync(claim, '{"by":');
    await expect(stageUp({ manifest: m, cwd: dir })).rejects.toMatchObject({ code: 'usage' });
  }, 120_000);

  it('starts one stage at a time, and stops one that is still starting', async () => {
    const dir = shop();
    const m = loadManifest(path.join(dir, 'rehearse.yaml'));
    const [first, second] = await Promise.allSettled([
      stageUp({ manifest: m, cwd: dir }),
      new Promise((resolve) => setTimeout(resolve, 50)).then(() => stageUp({ manifest: m, cwd: dir })),
    ]);
    try {
      expect(first).toMatchObject({ status: 'fulfilled', value: { running: true } });
      expect(second).toMatchObject({
        status: 'rejected',
        reason: { code: 'usage', message: expect.stringContaining('Another stage is starting') },
      });
    } finally {
      await stageDown(m);
    }
    const slow = slowToStart(dir);
    const starting = stageUp({ manifest: slow.manifest, cwd: dir, head: 'main' }).catch(
      (error: unknown) => error,
    );
    await until(() => slow.preparedBy() !== null);
    expect(await stageDown(slow.manifest)).toEqual({ v: 1, step: 'stop', running: false, stage: null });
    await until(() => !alive(slow.preparedBy()!), 5_000);
    expect(await starting).toMatchObject({
      code: 'stage',
      message: 'The stage was stopped before it started.',
    });
    expect(await stageState(slow.manifest)).toMatchObject({ running: false });
  }, 180_000);

  it('doesn’t stay up when what started it is gone before it is up', async () => {
    const dir = shop();
    const slow = slowToStart(dir);
    const gone = spawnSync(process.execPath, ['-e', '']).pid!;
    const ran = spawnSync(process.execPath, [path.join(ROOT, 'src', 'cli.ts'), 'stage', '--head', 'main'], {
      cwd: dir,
      env: { ...process.env, [STARTED_FOR]: String(gone) },
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect(ran.status).toBe(143);
    expect(ran.stdout).toBe('');
    const prepare = slow.preparedBy();
    if (prepare !== null) await until(() => !alive(prepare), 5_000);
    expect((await stageState(slow.manifest)).running).toBe(false);
  }, 90_000);

  it('says why it didn’t start, and leaves nothing running', async () => {
    const dir = shop();
    const failed = await cli(dir, 'stage', 'start', '--announce', 'nowhere.yaml', '--json');
    expect(failed.json).toMatchObject({
      ok: false,
      error: { code: 'stage', says: expect.stringMatching(/^The stage didn't start: .*nowhere\.yaml/) },
    });
    expect((await cli(dir, 'stage', 'status', '--json')).json).toMatchObject({ running: false });
  }, 60_000);

  it('takes only the flags and words each step takes', async () => {
    const dir = shop();
    for (const argv of [
      ['status', '--port', '4401'],
      ['stop', '--base', 'main'],
      ['start', '--static', 'copy'],
      ['stop', 'now'],
      ['begin'],
    ])
      expect((await cli(dir, 'stage', ...argv, '--json')).json).toMatchObject({ error: { code: 'usage' } });
  });
});
