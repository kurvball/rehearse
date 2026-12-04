import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launch } from '../src/drive/index.ts';
import { cli, meets, scratch, shop } from './helpers.ts';

const ROOT = path.join(import.meta.dirname, '..');
const CALLS = 'packages/api/items.hurl';
const PRICES = `${CALLS}#The owner sees every item`;
const COUNT = `${CALLS}#The count is right`;
const REPORT = 'packages/report/weekly.rehearse.yaml';
const WHY = 'Prices are now strings with two decimals.';
const UNDER = '/preview/';

interface Row {
  id: string;
  name: string;
  verdict: string | null;
  data: string;
}

const VERDICT_WORDS: Readonly<Record<string, string>> = {
  same: 'as on the base',
  said: 'changed and said so',
  unsaid: 'changed without saying so',
  new: 'new',
  fails: 'fails on the head',
};

const everyFileIn = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((f) => path.join(dir, f))
    .filter((f) => statSync(f).isFile());

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

function servedUnder(
  prefix: string,
  root: string,
  asked: string[],
): Promise<{ url: string; server: Server }> {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    asked.push(url.pathname);
    const inside = url.pathname.startsWith(prefix)
      ? decodeURIComponent(url.pathname.slice(prefix.length))
      : null;
    const file = inside === null ? null : path.join(root, inside === '' ? 'index.html' : inside);
    if (!file || !file.startsWith(root + path.sep) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () =>
      resolve({ url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, server }),
    ),
  );
}

let repo: string;
let out: string;
let copy: Record<string, unknown>;
let rows: Row[];

beforeAll(async () => {
  if (!existsSync(path.join(ROOT, 'dist', 'stage', 'client', 'client', 'static.js')))
    execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build.mjs')], { stdio: 'ignore' });
  repo = shop(true);
  mkdirSync(path.join(repo, '.rehearse'), { recursive: true });
  writeFileSync(
    path.join(repo, '.rehearse', 'announce.yaml'),
    `changes:\n  - scenario: '${PRICES}'\n    why: ${WHY}\n`,
  );
  await cli(repo, 'compare', '--base', 'main', '--json');
  out = path.join(scratch({}, true), 'preview');
  const said = await cli(repo, 'stage', '--static', out, '--json');
  expect(said.code).toBe(0);
  copy = said.json as Record<string, unknown>;
  rows = (JSON.parse(readFileSync(path.join(out, 'data', 'index.json'), 'utf8')) as { scenarios: Row[] })
    .scenarios;
});

describe('rehearse stage --static', () => {
  it('writes the page, the index and each scenario of the latest comparison, as the static schema says', () => {
    meets('static', copy);
    expect(copy).toMatchObject({ v: 1, dir: out, comparison: 'whole', scenarios: 8, artifacts: 2 });
    expect(readFileSync(path.join(out, 'index.html'), 'utf8')).toContain('data-stage="static"');
    for (const built of ['page/main.js', 'page/stage.css', 'page/client/static.js'])
      expect(existsSync(path.join(out, built)), built).toBe(true);
    expect(rows.map((r) => r.id)).toContain(PRICES);
    for (const r of rows) {
      const detail = JSON.parse(readFileSync(path.join(out, r.data), 'utf8')) as {
        scenario: { id: string };
        comparison: { verdict: string; why: string | null } | null;
      };
      expect(detail.scenario.id).toBe(r.id);
      expect(detail.comparison?.verdict ?? null).toBe(r.verdict);
    }
  });

  it('holds what the page shows and nothing more: no token, no local path, no observation it doesn’t show', () => {
    for (const file of everyFileIn(path.join(out, 'data'))) {
      const text = readFileSync(file, 'utf8');
      expect(text, file).not.toMatch(/local-(owner|member)-000/);
      expect(text, file).not.toContain(repo);
    }
  });

  it('writes again over an earlier copy, keeping what else is there, and refuses a folder that holds other files', async () => {
    writeFileSync(path.join(out, 'CNAME'), 'preview.example\n');
    expect((await cli(repo, 'stage', '--static', out, '--json')).code).toBe(0);
    expect(readFileSync(path.join(out, 'CNAME'), 'utf8')).toBe('preview.example\n');
    const elsewhere = scratch({ 'notes.txt': 'Mine.\n' });
    const refused = await cli(repo, 'stage', '--static', elsewhere, '--json');
    expect(refused.code).toBe(1);
    expect(refused.json).toMatchObject({ error: { code: 'exists' } });
    expect(readdirSync(elsewhere)).toEqual(['notes.txt']);
  });

  it('refuses when there is no comparison yet, and refuses a flag only a live stage takes', async () => {
    const fresh = scratch({ 'rehearse.yaml': 'base: main\n' });
    const none = await cli(fresh, 'stage', '--static', 'preview', '--json');
    meets('error', none.json);
    expect(none.code).toBe(1);
    expect(none.json).toMatchObject({ error: { code: 'no_comparison' } });
    expect(existsSync(path.join(fresh, 'preview'))).toBe(false);
    const live = await cli(repo, 'stage', '--static', out, '--port', '4401', '--json');
    expect(live.code).toBe(2);
    expect(live.json).toMatchObject({ error: { code: 'usage' } });
  });

  it('copies only the files the page shows, from what Rehearse kept or compared, and takes the partial comparison when there is no whole one', async () => {
    const own = scratch({ 'rehearse.yaml': 'base: main\n', '.rehearse/runs/r1/step-1.png': 'the screen' });
    const outside = scratch({ 'secret.png': 'not for the page' });
    const checkout = { path: own, ref: null, commit: null, dirty: true };
    const flow = {
      id: 'flows/buy.flow.yaml',
      kind: 'flow',
      name: 'Buy',
      file: 'flows/buy.flow.yaml',
      area: 'flows',
    };
    const broken = { ...flow, id: 'flows/sell.flow.yaml', name: 'Sell', file: 'flows/sell.flow.yaml' };
    const observation = path.join(own, '.rehearse', 'compare', 'then', 'head', 'buy.json');
    mkdirSync(path.dirname(observation), { recursive: true });
    writeFileSync(
      observation,
      JSON.stringify({
        v: 1,
        ok: true,
        scenario: flow,
        checkout,
        world: null,
        person: null,
        failures: [],
        broke: null,
        observed: {
          kind: 'flow',
          steps: [{ n: 1, step: { open: '/' }, ok: true, says: null, tree: '- main' }],
        },
        artifacts: [
          {
            kind: 'screenshot',
            path: path.join(own, '.rehearse', 'runs', 'r1', 'step-1.png'),
            label: 'step 1',
          },
          { kind: 'screenshot', path: path.join(outside, 'secret.png'), label: 'step 2' },
          { kind: 'output', path: own, label: 'Output folder' },
        ],
      }),
    );
    writeFileSync(
      path.join(own, '.rehearse', 'compare', 'latest-partial.json'),
      JSON.stringify({
        v: 1,
        base: { checkout: { ...checkout, ref: 'main' } },
        head: { checkout },
        line: '1 new',
        scenarios: [
          {
            scenario: flow,
            verdict: 'new',
            changed: false,
            said: null,
            why: null,
            failsOnBase: false,
            failsOnHead: false,
            differences: [],
            setAside: {},
            observations: { base: null, head: observation },
          },
        ],
        notRun: [{ scenario: broken, side: 'head', step: 'service web', says: 'It didn’t come up.' }],
      }),
    );
    const into = path.join(scratch(), 'copy');
    const said = await cli(own, 'stage', '--static', into, '--json');
    meets('static', said.json);
    expect(said.json).toMatchObject({ comparison: 'partial', scenarios: 2, artifacts: 1 });
    const index = JSON.parse(readFileSync(path.join(into, 'data', 'index.json'), 'utf8')) as {
      scenarios: Row[];
    };
    const [bought, notRun] = index.scenarios.map(
      (r) =>
        JSON.parse(readFileSync(path.join(into, r.data), 'utf8')) as {
          head: { artifacts: { kind: string; path: string }[] } | null;
          notRun: { side: string; says: string }[];
        },
    );
    expect(bought!.head!.artifacts).toEqual([
      {
        kind: 'screenshot',
        path: expect.stringMatching(/^data\/files\/[0-9a-f]{16}\/step-1\.png$/),
        label: 'step 1',
      },
    ]);
    expect(readFileSync(path.join(into, bought!.head!.artifacts[0]!.path), 'utf8')).toBe('the screen');
    expect(notRun).toMatchObject({ head: null, notRun: [{ side: 'head', says: 'It didn’t come up.' }] });
    for (const file of everyFileIn(into))
      expect(readFileSync(file, 'utf8')).not.toContain('not for the page');
  });
});

describe('the static copy, served under a sub-path, in a browser', () => {
  const asked: string[] = [];
  let at: { url: string; server: Server };

  beforeAll(async () => {
    at = await servedUnder(UNDER, out, asked);
  });

  afterAll(async () => {
    at?.server.closeAllConnections();
    await new Promise((resolve) => at?.server.close(resolve));
  });

  it('lists every scenario with its verdict, shows a Diff, a why and a failure, says it is a copy, and never asks a server', async () => {
    const browser = await launch();
    const requested: string[] = [];
    try {
      const page = await browser.newPage();
      page.on('request', (r) => requested.push(r.url()));
      await page.goto(`${at.url}${UNDER}`);
      const note = page.getByRole('note');
      await note.waitFor();
      expect(await note.textContent()).toMatch(
        /^A static copy of the comparison of [0-9a-f]{8} with main@[0-9a-f]{8}\. rehearse stage runs it live\.$/,
      );
      for (const r of rows) {
        const words = r.verdict ? VERDICT_WORDS[r.verdict]! : 'not compared';
        await page
          .getByRole('button', { name: new RegExp(`${escaped(r.name)}.*${escaped(words)}`) })
          .waitFor();
      }

      await page.getByRole('button', { name: /The weekly stock report/ }).click();
      await page.getByText('Changed without saying so', { exact: true }).first().waitFor();
      expect(await page.getByRole('button', { name: 'Diff' }).getAttribute('aria-pressed')).toBe('true');
      expect(await page.locator('td.changed').count()).toBe(2);
      const input = await page.getByRole('link', { name: 'stock.json' }).getAttribute('href');
      expect((await page.request.get(new URL(input!, page.url()).href)).status()).toBe(200);
      expect(page.url()).toContain(`${UNDER}?s=${encodeURIComponent(REPORT)}`);

      await page.getByRole('button', { name: /The owner sees every item/ }).click();
      await page.getByText(`Announced: ${WHY}`).waitFor();

      await page.goto(`${at.url}${UNDER}?s=${encodeURIComponent(COUNT)}&m=head`);
      await page.getByText('expected 3, got 2', { exact: false }).first().waitFor();
      await page.getByText('GET /items/count', { exact: true }).waitFor();
      for (const live of ['Run on the head', 'Compare', 'Send to the head', 'Works', 'Save'])
        expect(await page.getByRole('button', { name: live, exact: true }).count(), live).toBe(0);
      expect(await page.getByRole('alert').count()).toBe(0);
    } finally {
      await browser.close();
    }
    expect(asked.filter((p) => !p.startsWith(UNDER))).toEqual([]);
    expect(requested.filter((u) => !u.startsWith(`${at.url}${UNDER}`))).toEqual([]);
  });
});
