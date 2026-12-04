import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadManifest } from '../src/manifest/index.ts';
import { writeStaticCopy } from '../src/stage/index.ts';
import { cli, gitIn, meets, scratch } from './helpers.ts';

const ROOT = path.join(import.meta.dirname, '..');
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const contentHash = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex').slice(0, 16);

interface Row {
  id: string;
  data: string;
}

interface Detail {
  head: { observed: { log?: string }; artifacts: { kind: string; path: string; name?: string }[] } | null;
  notRun: { side: string; says: string }[];
}

const everyFileIn = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((f) => path.join(dir, f))
    .filter((f) => statSync(f).isFile());

const refOf = (id: string, kind: string) => ({ id, kind, name: id, file: id, area: 'here' });

function comparisonIn(
  own: string,
  o: { scenarios: { id: string; kind: string; head: string }[]; notRun: string; line: string },
) {
  const checkout = { path: own, ref: null, commit: null, dirty: false };
  return {
    v: 1,
    ok: false,
    base: { checkout: { ...checkout, ref: 'main' }, ok: true },
    head: { checkout, ok: true },
    line: o.line,
    counts: { same: 0, said: 0, unsaid: 0, new: o.scenarios.length, fails: 0, gone: 0, notRun: 1 },
    scenarios: o.scenarios.map((s) => ({
      scenario: refOf(s.id, s.kind),
      verdict: 'new',
      changed: false,
      said: null,
      why: null,
      failsOnBase: false,
      failsOnHead: false,
      differences: [],
      setAside: {},
      observations: { base: null, head: s.head },
    })),
    notRun: [{ scenario: refOf('flows/sell.flow.yaml', 'flow'), side: 'head', step: 'up', says: o.notRun }],
    gone: [],
    announcedUnchanged: [],
    byChange: [],
  };
}

function observationIn(own: string, name: string, observed: object, artifacts: object[]): string {
  const file = path.join(own, '.rehearse', 'compare', 'then', 'head', `${name}.json`);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(
    file,
    JSON.stringify({
      v: 1,
      ok: true,
      failures: [],
      broke: null,
      world: null,
      person: null,
      observed,
      artifacts,
    }),
  );
  return file;
}

let own: string;
let outside: string;

beforeAll(() => {
  if (!existsSync(path.join(ROOT, 'dist', 'stage', 'client', 'client', 'static.js')))
    execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build.mjs')], { stdio: 'ignore' });
  outside = scratch({ 'secret.png': 'not for the page' }, true);
  own = realpathSync(
    scratch(
      {
        'rehearse.yaml': 'base: main\n',
        '.gitignore': '.rehearse\n.env\n',
        '.env': 'TOKEN=never-published\n',
        'page.html': '<script>alert(1)</script>\n',
        '.rehearse/runs/r1/step-1.png': PNG.toString('latin1'),
        '.rehearse/runs/r1/fake.png': '<svg onload="alert(1)"/>',
        '.rehearse/logs/stage.log': 'a log line for no one\n',
      },
      true,
    ),
  );
  writeFileSync(path.join(own, '.rehearse', 'runs', 'r1', 'step-1.png'), PNG);
  gitIn(own, 'init', '-q', '-b', 'main');
  gitIn(own, 'add', '-A');
  gitIn(own, 'commit', '-qm', 'A page');
  const runs = path.join(own, '.rehearse', 'runs', 'r1');
  const flow = observationIn(own, 'buy', { kind: 'flow', steps: [] }, [
    { kind: 'screenshot', path: path.join(runs, 'step-1.png'), label: 'step 1' },
    { kind: 'screenshot', path: path.join(runs, 'fake.png'), label: 'step 2' },
    { kind: 'screenshot', path: path.join(own, '.rehearse', 'logs', 'stage.log'), label: 'step 3' },
    { kind: 'screenshot', path: path.join(outside, 'secret.png'), label: 'step 4' },
    { kind: 'output', path: own, label: 'Output folder' },
  ]);
  const file = observationIn(
    own,
    'report',
    {
      kind: 'file',
      log: `read ${homedir()}/.npmrc, then /home/someone/app.js and ${own}/page.html, from the route /home`,
    },
    [
      { kind: 'input', path: path.join(own, 'page.html'), label: 'Input' },
      { kind: 'input', path: path.join(own, '.env'), label: 'Input' },
    ],
  );
  writeFileSync(
    path.join(own, '.rehearse', 'compare', 'latest-partial.json'),
    JSON.stringify(
      comparisonIn(own, {
        scenarios: [
          { id: 'flows/buy.flow.yaml', kind: 'flow', head: flow },
          { id: 'report.rehearse.yaml', kind: 'file', head: file },
        ],
        notRun: `web runs in ${own}/apps/web, which isn't there.`,
        line: `The base didn't come up (prepare): ${homedir()}/.cache/pnpm failed`,
      }),
    ),
  );
});

describe('what a public static copy holds', () => {
  it('copies a tracked input as plain text and a real screenshot from a run, and nothing untracked, logged, outside or posing as an image', async () => {
    const into = path.join(scratch(), 'copy');
    const said = await cli(own, 'stage', '--static', into, '--json');
    meets('static', said.json);
    expect(said.json).toMatchObject({ comparison: 'partial', scenarios: 3, artifacts: 2 });
    const index = JSON.parse(readFileSync(path.join(into, 'data', 'index.json'), 'utf8')) as {
      line: string;
      scenarios: Row[];
    };
    const [bought, reported] = index.scenarios.map(
      (r) => JSON.parse(readFileSync(path.join(into, r.data), 'utf8')) as Detail,
    );
    expect(bought!.head!.artifacts).toEqual([
      {
        kind: 'screenshot',
        path: `data/files/${contentHash(PNG)}/step-1.png`,
        label: 'step 1',
      },
    ]);
    expect(readFileSync(path.join(into, bought!.head!.artifacts[0]!.path))).toEqual(PNG);
    expect(reported!.head!.artifacts).toEqual([
      {
        kind: 'input',
        path: `data/files/${contentHash(readFileSync(path.join(own, 'page.html')))}/page.html.txt`,
        label: 'Input',
        name: 'page.html',
      },
    ]);
    const published = everyFileIn(path.join(into, 'data', 'files'));
    expect(published.every((f) => /\.(png|txt)$/.test(f))).toBe(true);
    for (const f of everyFileIn(path.join(into, 'data'))) {
      const text = readFileSync(f, 'utf8');
      for (const never of ['not for the page', 'never-published', 'a log line for no one', 'onload'])
        expect(text, f).not.toContain(never);
    }
  });

  it('turns the home folder, the checkouts and anyone’s home into placeholders, in what ran, in why one didn’t, and in the line', async () => {
    const into = path.join(scratch(), 'copy');
    await cli(own, 'stage', '--static', into, '--json');
    const index = JSON.parse(readFileSync(path.join(into, 'data', 'index.json'), 'utf8')) as {
      line: string;
      scenarios: Row[];
    };
    const [, reported, notRun] = index.scenarios.map(
      (r) => JSON.parse(readFileSync(path.join(into, r.data), 'utf8')) as Detail,
    );
    expect(index.line).toBe("The base didn't come up (prepare): ~/.cache/pnpm failed");
    expect(reported!.head!.observed.log).toBe(
      'read ~/.npmrc, then ~/app.js and {{checkout}}/page.html, from the route /home',
    );
    expect(notRun!.notRun).toEqual([
      { side: 'head', step: 'up', says: "web runs in {{checkout}}/apps/web, which isn't there." },
    ]);
    for (const f of everyFileIn(path.join(into, 'data')).filter((x) => x.endsWith('.json'))) {
      const text = readFileSync(f, 'utf8');
      expect(text, f).not.toContain(own);
      expect(text, f).not.toContain(homedir());
    }
  });

  it('refuses a comparison of the wrong shape before it touches the folder', async () => {
    const broken = scratch({ 'rehearse.yaml': 'base: main\n', '.rehearse/compare/latest.json': '{}' });
    const into = path.join(scratch(), 'copy');
    const said = await cli(broken, 'stage', '--static', into, '--json');
    expect(said.code).toBe(1);
    expect(said.json).toMatchObject({ error: { code: 'no_comparison' } });
    expect(existsSync(into)).toBe(false);
  });

  it('leaves an earlier copy as it was when the page isn’t built', async () => {
    const into = path.join(scratch(), 'copy');
    expect((await cli(own, 'stage', '--static', into, '--json')).code).toBe(0);
    const before = everyFileIn(into).map((f) => [f, readFileSync(f, 'utf8')]);
    expect(() =>
      writeStaticCopy(loadManifest(path.join(own, 'rehearse.yaml')), into, {
        head: own,
        base: 'main',
        page: scratch(),
      }),
    ).toThrow("The stage's page isn't built");
    expect(everyFileIn(into).map((f) => [f, readFileSync(f, 'utf8')])).toEqual(before);
  });
});
