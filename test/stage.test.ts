import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { connect } from 'node:net';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launch } from '../src/drive/index.ts';
import { loadManifest } from '../src/manifest/index.ts';
import { alive } from '../src/services/index.ts';
import { runningStage, startStage, type Stage } from '../src/stage/index.ts';
import { cli, gitIn, meets, scratch, shop } from './helpers.ts';

const ROOT = path.join(import.meta.dirname, '..');
const CALLS = 'packages/api/items.hurl';

let dir: string;
let stage: Stage;

const get = async <T>(p: string, at = stage): Promise<T> =>
  (await (await fetch(new URL(p, at.url))).json()) as T;
const post = async <T>(p: string, body: unknown, at = stage): Promise<T> =>
  (await (
    await fetch(new URL(p, at.url), {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
    })
  ).json()) as T;

const withForbiddenHeaders = (p: string, headers: Record<string, string>, body?: string) =>
  new Promise<number>((resolve, reject) => {
    const req = request(
      new URL(p, stage.url),
      { method: body === undefined ? 'GET' : 'POST', headers },
      (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      },
    );
    req.on('error', reject);
    req.end(body);
  });

beforeAll(async () => {
  if (!existsSync(path.join(ROOT, 'dist', 'stage', 'client', 'main.js')))
    execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build.mjs')], { stdio: 'ignore' });
  dir = shop(true);
  gitIn(dir, 'config', 'user.name', 'Robin');
  await cli(dir, 'compare', '--base', 'main');
  stage = await startStage({
    manifest: loadManifest(path.join(dir, 'rehearse.yaml')),
    repo: dir,
    cwd: dir,
    head: null,
    base: null,
    port: 0,
    progress: () => undefined,
  });
});

afterAll(async () => {
  await stage?.close();
});

describe('the stage’s API', () => {
  it('lists every scenario with its verdict, grouped by area, with the people and worlds', async () => {
    const index = await get<{
      line: string;
      scenarios: { id: string; area: string; verdict: string | null }[];
      people: string[];
      worlds: string[];
      you: unknown;
    }>('/api/index');
    expect(index.line).toMatch(/^2 as on the base/);
    expect(index.scenarios.find((s) => s.id === `${CALLS}#The count is right`)).toMatchObject({
      verdict: 'fails',
      area: '@shop/api',
    });
    expect(index.people).toEqual(['owner', 'member']);
    expect(index.worlds).toEqual(['empty', 'stocked']);
    expect(index.you).toEqual({ kind: 'person', name: 'Robin' });
  });

  it('gives a scenario with both observations and its comparison', async () => {
    const d = await get<{
      comparison: { verdict: string; differences: unknown[] };
      base: { observed: { status: number } };
      head: { observed: { status: number } };
    }>(`/api/scenario?id=${encodeURIComponent(`${CALLS}#A member isn't told the admin page exists`)}`);
    expect(d.comparison.verdict).toBe('said');
    expect([d.base.observed.status, d.head.observed.status]).toEqual([404, 403]);
  });

  it('sends an edited call to a side, signed in, from its world', async () => {
    const answer = await post<{ status: number; body: { count: number } }>('/api/send', {
      side: 'base',
      text: '# Count\nGET {{api}}/items/count\nAuthorization: Bearer {{owner}}\nHTTP 200\n',
    });
    expect(answer).toMatchObject({ status: 200, body: { count: 3 } });
    expect(JSON.stringify(answer)).not.toContain('local-owner-0001');
  });

  it('keeps a person’s try, as the try schema says', async () => {
    const id = `${CALLS}#The count is right`;
    const t = await post<Record<string, unknown>>('/api/try', {
      id,
      works: false,
      note: 'The count skips cheap items.',
      mode: 'diff',
    });
    meets('try', t);
    expect(t).toMatchObject({ verdict: 'fails', works: false });
    const kept = readFileSync(path.join(dir, '.rehearse', 'tries.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as unknown);
    expect(kept.at(-1)).toEqual(t);
    expect((await get<{ tries: unknown[] }>(`/api/tries?id=${encodeURIComponent(id)}`)).tries[0]).toEqual(t);
    expect(t).not.toHaveProperty('speaker');
  });

  it('keeps who answered, an agent standing in for a person included, and refuses a speaker it can’t read', async () => {
    const id = `${CALLS}#The count is right`;
    const t = await post<Record<string, unknown>>('/api/try', {
      id,
      works: true,
      speaker: { kind: 'agent', name: '  Lead\u202e\n', onBehalfOf: 'Robin', extra: true },
    });
    meets('try', t);
    expect(t.speaker).toEqual({ kind: 'agent', name: 'Lead', onBehalfOf: 'Robin' });
    expect((await get<{ tries: unknown[] }>(`/api/tries?id=${encodeURIComponent(id)}`)).tries[0]).toEqual(t);
    for (const speaker of [
      'Robin',
      { kind: 'robot', name: 'Lead' },
      { kind: 'person', name: ' ' },
      { kind: 'agent', name: 'Lead', onBehalfOf: 7 },
      { kind: 'person', name: 'R'.repeat(201) },
      { kind: 'person', name: '\u200b\u202e' },
    ])
      expect(
        (await post<{ error: { code: string } }>('/api/try', { id, works: true, speaker })).error.code,
      ).toBe('usage');
  });

  it('refuses a file outside what it compares, through a link out of it, or in git’s own folder', async () => {
    const files = (f: string) => fetch(new URL(`/files?path=${encodeURIComponent(f)}`, stage.url));
    expect((await files('/etc/passwd')).status).toBe(404);
    symlinkSync('/etc/passwd', path.join(dir, 'out.txt'));
    expect((await files(path.join(dir, 'out.txt'))).status).toBe(404);
    expect((await files(path.join(dir, '.git', 'HEAD'))).status).toBe(404);
    const ok = await files(path.join(dir, 'rehearse.yaml'));
    expect(ok.status).toBe(200);
    expect(ok.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('turns away another site’s page, another name for it, and a body that isn’t JSON', async () => {
    const send = JSON.stringify({ side: 'base', text: 'GET {{api}}/health\n' });
    const own = new URL(stage.url).host;
    const json = { 'content-type': 'application/json' };
    expect(
      await withForbiddenHeaders('/api/send', { ...json, host: own, origin: 'https://evil.example' }, send),
    ).toBe(403);
    expect(await withForbiddenHeaders('/api/send', { 'content-type': 'text/plain', host: own }, send)).toBe(
      415,
    );
    expect(await withForbiddenHeaders('/files?path=/etc/hostname', { host: 'evil.example' })).toBe(403);
    expect(await withForbiddenHeaders('/api/index', { host: own, origin: `http://${own}` })).toBe(200);
  });

  it('lets another site link to the page, but not ask the API or the files anything, even by GET', async () => {
    const own = new URL(stage.url).host;
    expect(await withForbiddenHeaders('/', { host: own, 'sec-fetch-site': 'cross-site' })).toBe(200);
    expect(await withForbiddenHeaders('/api/piece?id=x', { host: own, 'sec-fetch-site': 'cross-site' })).toBe(
      403,
    );
    expect(await withForbiddenHeaders('/files?path=x', { host: own, 'sec-fetch-site': 'same-site' })).toBe(
      403,
    );
  });

  it('never sends a person’s token to an address that isn’t one of the product’s services', async () => {
    const answer = await post<{ ok: boolean; error: { says: string } }>('/api/send', {
      side: 'head',
      text: 'GET http://127.0.0.1:9/steal\nAuthorization: Bearer {{owner}}\n',
    });
    expect(answer.ok).toBe(false);
    expect(answer.error.says).toContain("only to this product's services");
  });

  it('keeps answering after a request it can’t read', async () => {
    const said = await new Promise<string>((resolve) => {
      const socket = connect(Number(new URL(stage.url).port), '127.0.0.1', () =>
        socket.end(`GET // HTTP/1.1\r\nHost: ${new URL(stage.url).host}\r\nConnection: close\r\n\r\n`),
      );
      let text = '';
      socket.on('data', (d) => (text += String(d)));
      socket.on('close', () => resolve(text));
    });
    expect(said).toMatch(/^HTTP\/1\.1 (400|404)/);
    expect((await fetch(new URL('/api/index', stage.url))).status).toBe(200);
  });

  it('says which line of a hand-edited call it can’t read, and which world or person it doesn’t know, leaving nothing up in that world', async () => {
    const typo = await post<{ error: { code: string; says: string } }>('/api/send', {
      side: 'base',
      text: 'GET {{api}}/items\n```json\n{',
    });
    expect(typo.error).toMatchObject({ code: 'usage' });
    expect(typo.error.says).toMatch(/^Line \d+:/);
    expect(
      (
        await post<{ error: { code: string } }>('/api/send', {
          side: 'base',
          text: 'GET {{api}}/health',
          world: 'ghost',
        })
      ).error.code,
    ).toBe('no_world');
    expect(
      (
        await post<{ error: { code: string } }>('/api/run', {
          id: `${CALLS}#The count is right`,
          person: 'nobody',
        })
      ).error.code,
    ).toBe('no_person');
    const after = await post<{ status: number; body: { count: number } }>('/api/send', {
      side: 'base',
      text: 'GET {{api}}/items/count\nAuthorization: Bearer {{owner}}\n',
    });
    expect(after).toMatchObject({ status: 200, body: { count: 3 } });
  });

  it('keeps an answer given on the command line as the stage keeps one, and refuses one that doesn’t say who', async () => {
    const id = `${CALLS}#The count is right`;
    const out = await cli(
      dir,
      'answer',
      id,
      '--doesnt',
      '--by',
      'agent:Lead',
      '--for',
      'Robin',
      '--note',
      'Still skips the cheap items.',
      '--mode',
      'diff',
      '--json',
    );
    expect(out.code).toBe(0);
    meets('try', out.json);
    expect(out.json).toMatchObject({
      scenario: id,
      works: false,
      note: 'Still skips the cheap items.',
      speaker: { kind: 'agent', name: 'Lead', onBehalfOf: 'Robin' },
      mode: 'diff',
      verdict: 'fails',
    });
    expect((out.json as { base: unknown }).base).toEqual(expect.stringMatching(/^[0-9a-f]{40}$/));
    expect((await get<{ tries: unknown[] }>(`/api/tries?id=${encodeURIComponent(id)}`)).tries[0]).toEqual(
      out.json,
    );
    expect((await cli(dir, 'answer', id, '--works', '--by', 'person:Robin')).text).toBe(
      `Kept: ✓ Works for ${id} (head), by Robin; it was fails.\n`,
    );
    for (const wrong of [
      [id, '--works'],
      [id, '--works', '--by', 'Lead'],
      [id, '--works', '--by', 'robot:Lead'],
      [id, '--works', '--doesnt', '--by', 'person:Robin'],
      [id, '--works', '--by', 'person:Robin', '--mode', 'sideways'],
    ])
      expect((await cli(dir, 'answer', ...wrong, '--json')).json).toMatchObject({ error: { code: 'usage' } });
    expect(
      (await cli(dir, 'answer', 'nope#Nothing', '--works', '--by', 'person:Robin', '--json')).json,
    ).toMatchObject({
      error: { code: 'no_scenario' },
    });
    gitIn(dir, 'commit', '-q', '--allow-empty', '-m', 'Later than the comparison');
    try {
      expect((await cli(dir, 'answer', id, '--works', '--by', 'person:Robin', '--json')).json).toMatchObject({
        verdict: null,
        base: null,
        head: expect.stringMatching(/^[0-9a-f]{40}$/),
      });
    } finally {
      gitIn(dir, 'reset', '-q', '--soft', 'HEAD~1');
    }
  });

  it('keeps only a try that says whether it works, for a scenario that exists', async () => {
    expect((await post<{ error: { code: string } }>('/api/try', {})).error.code).toBe('usage');
    expect(
      (await post<{ error: { code: string } }>('/api/try', { id: 'nope#Nothing', works: true })).error.code,
    ).toBe('no_scenario');
    expect((await post<{ error: { code: string } }>('/api/compare', { id: 'nope#Nothing' })).error.code).toBe(
      'no_scenario',
    );
  });

  it('runs and compares one scenario at a time, however many are asked for at once, and one compared doesn’t stand for the whole repository', async () => {
    const id = `${CALLS}#The count is right`;
    const [head, base, sent] = await Promise.all([
      post<{ ok: boolean; observed: { status: number } }>('/api/run', { id, side: 'head' }),
      post<{ ok: boolean; observed: { status: number } }>('/api/run', { id, side: 'base' }),
      post<{ status: number }>('/api/send', { side: 'head', text: 'GET {{api}}/health\n' }),
    ]);
    meets('observation', head);
    expect([base.ok, head.ok, sent.status]).toEqual([true, false, 200]);
    const c = await post<{ entry: { verdict: string }; line: string }>('/api/compare', { id });
    expect(c.entry.verdict).toBe('fails');
    const index = await get<{ line: string }>('/api/index');
    expect(index.line).toMatch(/^2 as on the base/);
  });

  it('keeps the whole comparison when the base of one scenario won’t come up', async () => {
    const before = readFileSync(path.join(dir, '.rehearse', 'compare', 'latest.json'), 'utf8');
    const out = await cli(dir, 'compare', `${CALLS}#The count is right`, '--base', 'no-such-ref', '--json');
    expect(out.json).toMatchObject({ ok: false, base: { ok: false } });
    expect(readFileSync(path.join(dir, '.rehearse', 'compare', 'latest.json'), 'utf8')).toBe(before);
  });
});

describe('the stage, with pieces and flows', () => {
  let ui: string;
  let at: Stage;

  beforeAll(async () => {
    ui = scratch({}, true);
    cpSync(path.join(import.meta.dirname, 'fixtures', 'ui'), ui, { recursive: true });
    symlinkSync(path.join(ROOT, 'node_modules'), path.join(ui, 'node_modules'));
    writeFileSync(path.join(ui, '.gitignore'), 'node_modules\n.rehearse\n');
    gitIn(ui, 'init', '-q', '-b', 'main');
    gitIn(ui, 'add', '-A');
    gitIn(ui, 'commit', '-qm', 'Pieces and a flow');
    at = await startStage({
      manifest: loadManifest(path.join(ui, 'rehearse.yaml')),
      repo: ui,
      cwd: ui,
      head: null,
      base: null,
      port: Number(new URL(stage.url).port),
      anyPort: true,
      progress: () => undefined,
    });
  });

  afterAll(async () => {
    await at?.close();
  });

  it('takes a free port when the one asked for is taken and it may', () => {
    expect(at.port).not.toBe(stage.port);
  });

  it('serves a piece’s canvas on either side', async () => {
    const id = encodeURIComponent('src/Counter.stories.tsx#Default');
    for (const side of ['head', 'base']) {
      const { url } = await get<{ url: string }>(`/api/piece?id=${id}&side=${side}`, at);
      expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\//);
      expect((await fetch(url)).status).toBe(200);
    }
  });

  it('shows what was compared when only some scenarios were', async () => {
    await cli(ui, 'compare', 'src/Badge.stories.tsx#Primary', '--base', 'main');
    const index = await get<{ line: string; scenarios: { id: string; verdict: string | null }[] }>(
      '/api/index',
      at,
    );
    expect(index.line).toMatch(/^1 of \d+ compared · 1 as on the base/);
    expect(index.scenarios.find((s) => s.id === 'src/Badge.stories.tsx#Primary')!.verdict).toBe('same');
  });

  it('runs a flow on the head', async () => {
    const out = await post<{ ok: boolean; observed: { steps: { tree: string }[] } }>(
      '/api/run',
      { id: 'flows/counter.flow.yaml', side: 'head' },
      at,
    );
    meets('observation', out);
    expect(out.ok).toBe(true);
    expect(out.observed.steps.at(-1)!.tree).toContain('2 in the basket');
  });

  it('says at once that it is going: its stage.json stops naming it while it still answers', async () => {
    const manifest = loadManifest(path.join(ui, 'rehearse.yaml'));
    expect(await runningStage(manifest)).toMatchObject({ url: at.url, pid: process.pid });
    at.forget();
    expect(await runningStage(manifest)).toBeNull();
    expect((await fetch(new URL('/api/index', at.url))).status).toBe(200);
  });
});

describe('the stage’s Compare, with an announcement', () => {
  const PRICES = `${CALLS}#The owner sees every item`;
  const REPORT = 'packages/report/weekly.rehearse.yaml';
  const WHY = 'Prices are now strings with two decimals.';
  const announcing = `changes:\n  - scenario: '${PRICES}'\n    why: ${WHY}\n`;
  type Answer = { entry: { verdict: string; said: string | null; why: string | null } };

  const stageOn = (
    repo: string,
    more: { announce?: string; announceFrom?: 'changesets'; said?: string[] } = {},
  ) =>
    startStage({
      manifest: loadManifest(path.join(repo, 'rehearse.yaml')),
      repo,
      cwd: repo,
      head: null,
      base: null,
      port: 0,
      progress: () => undefined,
      ...more,
    });

  it('passes --announce and --said on, and the page says why it changed', async () => {
    const repo = shop();
    writeFileSync(path.join(repo, 'announce.yaml'), announcing);
    const at = await stageOn(repo, {
      announce: path.join(repo, 'announce.yaml'),
      said: ['packages/report/**'],
    });
    const browser = await launch();
    try {
      const page = await browser.newPage();
      await page.goto(`${at.url}?s=${encodeURIComponent(PRICES)}&m=diff`);
      await page.getByRole('button', { name: 'Compare', exact: true }).first().click();
      await page.getByText(`Announced: ${WHY}`).waitFor();
      const shown = await get<{ comparison: { verdict: string; said: string; why: string } }>(
        `/api/scenario?id=${encodeURIComponent(PRICES)}`,
        at,
      );
      expect(shown.comparison).toMatchObject({ verdict: 'said', said: 'announced', why: WHY });
      expect((await post<Answer>('/api/compare', { id: REPORT }, at)).entry).toEqual(
        expect.objectContaining({ verdict: 'said', said: 'announced', why: 'Said on the command line.' }),
      );
    } finally {
      await browser.close();
      await at.close();
    }
  });

  it('reads the default announcement when it is given none, as rehearse compare does', async () => {
    const repo = shop();
    mkdirSync(path.join(repo, '.rehearse'), { recursive: true });
    writeFileSync(path.join(repo, '.rehearse', 'announce.yaml'), announcing);
    const at = await stageOn(repo);
    try {
      expect((await post<Answer>('/api/compare', { id: PRICES }, at)).entry).toEqual(
        expect.objectContaining({ verdict: 'said', said: 'announced', why: WHY }),
      );
      expect((await post<Answer>('/api/compare', { id: REPORT }, at)).entry).toEqual(
        expect.objectContaining({ verdict: 'unsaid', said: null }),
      );
    } finally {
      await at.close();
    }
  });

  it('reads the changesets the change adds, with --announce-from changesets', async () => {
    const repo = shop();
    mkdirSync(path.join(repo, '.changeset'), { recursive: true });
    writeFileSync(
      path.join(repo, '.changeset', 'prices.md'),
      `---\n'shop': minor\n---\n\n${WHY}\n\n\`\`\`announce\nrehearse: ${PRICES}\n\`\`\`\n`,
    );
    const at = await stageOn(repo, { announceFrom: 'changesets' });
    try {
      expect((await post<Answer>('/api/compare', { id: PRICES }, at)).entry).toEqual(
        expect.objectContaining({ verdict: 'said', said: 'announced', why: WHY }),
      );
    } finally {
      await at.close();
    }
  });

  it('refuses to start with an announcement it can’t read', async () => {
    const repo = shop();
    const out = await cli(repo, 'stage', '--announce', 'nowhere.yaml', '--said', REPORT, '--json');
    expect(out.code).toBe(1);
    expect(out.json).toMatchObject({ error: { code: 'announce' } });
    expect(await runningStage(loadManifest(path.join(repo, 'rehearse.yaml')))).toBeNull();
  });
});

describe('the stage, in a browser', () => {
  it('finds a scenario, shows its Diff and verdict, records Works with a note, and shows what a failing scenario did, not an error', async () => {
    const browser = await launch();
    try {
      const page = await browser.newPage();
      await page.goto(stage.url);
      await page.getByRole('searchbox', { name: 'Find a scenario' }).fill('weekly');
      await page.getByRole('button', { name: /The weekly stock report/ }).click();
      await page.getByText('Changed without saying so', { exact: true }).first().waitFor();
      expect(await page.getByRole('button', { name: 'Diff' }).getAttribute('aria-pressed')).toBe('true');
      expect(await page.locator('td.changed').count()).toBe(2);
      await page.getByRole('button', { name: 'Works' }).click();
      await page.getByRole('textbox', { name: 'A note' }).fill('Two decimals read better.');
      await page.getByRole('button', { name: 'Save' }).click();
      await page.getByText('“Two decimals read better.”', { exact: false }).waitFor();
      expect(
        await page.getByRole('list', { name: 'Earlier tries' }).getByRole('listitem').first().textContent(),
      ).toContain('✓ Works · diff · Robin · “Two decimals read better.”');
      expect(page.url()).toContain('s=packages%2Freport%2Fweekly.rehearse.yaml');
      await page.goto(`${stage.url}?s=${encodeURIComponent(`${CALLS}#The count is right`)}&m=head`);
      await page.getByRole('button', { name: 'Run on the head' }).click();
      await page.getByText('expected 3, got 2', { exact: false }).first().waitFor();
      expect(await page.getByRole('alert').count()).toBe(0);
    } finally {
      await browser.close();
    }
  });
});

describe('rehearse open', () => {
  it('starts a stage when none runs, says how to stop it, and a second stage is refused', async () => {
    const other = shop();
    const id = `${CALLS}#The count is right`;
    expect((await cli(other, 'open', id, '--no-start', '--json')).json).toMatchObject({
      error: { code: 'stage' },
    });
    expect((await cli(other, 'open', id, '--port', 'abc', '--json')).json).toMatchObject({
      error: { code: 'usage' },
    });
    const out = await cli(other, 'open', id);
    const kept = JSON.parse(readFileSync(path.join(other, '.rehearse', 'stage.json'), 'utf8')) as {
      url: string;
      pid: number;
    };
    try {
      expect(out.text).toContain(`${kept.url}?s=`);
      expect(out.text).toContain(`kill ${kept.pid}`);
      expect((await fetch(new URL('/api/index', kept.url))).status).toBe(200);
      await expect(
        startStage({
          manifest: loadManifest(path.join(other, 'rehearse.yaml')),
          repo: other,
          cwd: other,
          head: null,
          base: null,
          port: 0,
          progress: () => undefined,
        }),
      ).rejects.toThrow(`kill ${kept.pid}`);
    } finally {
      process.kill(kept.pid, 'SIGTERM');
      for (let i = 0; i < 50 && alive(kept.pid); i++) await new Promise((r) => setTimeout(r, 100));
    }
    expect(alive(kept.pid)).toBe(false);
  }, 60_000);

  it('doesn’t take a live process that isn’t a stage for one', async () => {
    const other = scratch({
      'rehearse.yaml': 'base: main\n',
      '.rehearse/stage.json': JSON.stringify({ url: 'http://127.0.0.1:9/', port: 9, pid: process.pid }),
    });
    expect(await runningStage(loadManifest(path.join(other, 'rehearse.yaml')))).toBeNull();
  });

  it('prints the stage’s address for a scenario when the stage runs', async () => {
    const out = await cli(dir, 'open', `${CALLS}#The count is right`, '--json');
    meets('open', out.json);
    expect(out.json).toMatchObject({
      started: false,
      url: `${stage.url}?s=${encodeURIComponent(`${CALLS}#The count is right`)}`,
    });
    expect((await cli(dir, 'open', 'nope', '--json')).json).toMatchObject({ error: { code: 'no_scenario' } });
  });
});
