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

const ANYONES_HOME: readonly (readonly [string, string])[] = [
  ['HOME=/home/alice', 'HOME=~'],
  ['cd /home/alice && ls', 'cd ~ && ls'],
  ['-I/home/alice/include', '-I~/include'],
  ['{"stack":"Error\\n/home/alice/proj/x.js"}', '{"stack":"Error\\n~/proj/x.js"}'],
  ['C:\\\\Users\\\\alice\\\\proj', '~\\\\proj'],
  ['c:\\users\\alice', '~'],
  ['/users/alice/x', '~/x'],
  ['/root/x and /root', '~/x and ~'],
  ['/rooted/x and the route /home', '/rooted/x and the route /home'],
  ['/mnt/c/Users/alice/x and /c/Users/alice/x', '~/x and ~/x'],
  ['/var/home/alice/x, /export/home/alice and /data/home/alice/x', '~/x, ~ and ~/x'],
  ['\\/home\\/alice\\/x', '~\\/x'],
  ['%2Fhome%2Falice%2Fx and %2FUsers%2Falice', '~%2Fx and ~'],
];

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
      scenario: refOf(name, 'file'),
      checkout: { path: own, ref: null, commit: null, dirty: false },
      world: null,
      person: null,
      standins: [],
      failures: [],
      broke: null,
      observed,
      artifacts,
      ms: 1,
      at: '2026-12-04T00:00:00.000Z',
      rehearse: '1.6.0',
    }),
  );
  return file;
}

let own: string;
let outside: string;
let knownFolders: (readonly [string, string])[];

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
        'notes.md': 'A placeholder.\n',
        'staged.md': 'A placeholder.\n',
        '.rehearse/runs/r1/fake.png': '<svg onload="alert(1)"/>',
        '.rehearse/logs/stage.log': 'a log line for no one\n',
      },
      true,
    ),
  );
  writeFileSync(path.join(own, '.rehearse', 'runs', 'r1', 'step-1.png'), PNG);
  writeFileSync(
    path.join(own, 'page.html'),
    `<script>alert(1)</script>\n<!-- built in /home/alice/site from ${own}/src -->\n`,
  );
  gitIn(own, 'init', '-q', '-b', 'main');
  gitIn(own, 'add', '-A');
  gitIn(own, 'commit', '-qm', 'A page');
  writeFileSync(path.join(own, 'notes.md'), 'An unstaged secret.\n');
  writeFileSync(path.join(own, 'staged.md'), 'A staged secret.\n');
  gitIn(own, 'add', 'staged.md');
  knownFolders = [
    [`${own.replaceAll('/', '\\/')}\\/page.html`, '{{checkout}}\\/page.html'],
    [encodeURIComponent(`${own}/page.html`), '{{checkout}}%2Fpage.html'],
    [`${homedir().replaceAll('/', '\\/')}\\/.npmrc`, '~\\/.npmrc'],
    [`${homedir()}/.npmrc and ${own}/page.html`, '~/.npmrc and {{checkout}}/page.html'],
  ];
  const runs = path.join(own, '.rehearse', 'runs', 'r1');
  const flow = observationIn(own, 'buy', { kind: 'flow', driver: 'browser', steps: [] }, [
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
      exit: 0,
      outputs: [],
      log: [...ANYONES_HOME, ...knownFolders].map(([said]) => said).join('\n'),
    },
    ['page.html', '.env', 'notes.md', 'staged.md'].map((f) => ({
      kind: 'input',
      path: path.join(own, f),
      label: 'Input',
    })),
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

const copied = async (): Promise<{ into: string; details: Detail[]; line: string }> => {
  const into = path.join(scratch(), 'copy');
  const said = await cli(own, 'stage', '--static', into, '--json');
  expect(said.json, JSON.stringify(said.json)).toMatchObject({ v: 1, dir: into });
  const index = JSON.parse(readFileSync(path.join(into, 'data', 'index.json'), 'utf8')) as {
    line: string;
    scenarios: Row[];
  };
  const details = index.scenarios.map(
    (r) => JSON.parse(readFileSync(path.join(into, r.data), 'utf8')) as Detail,
  );
  return { into, details, line: index.line };
};

describe('what a public static copy holds', () => {
  it('copies an unchanged tracked input as plain text and a real screenshot from a run, and nothing untracked, changed, logged, outside or posing as an image', async () => {
    const into = path.join(scratch(), 'copy');
    const said = await cli(own, 'stage', '--static', into, '--json');
    meets('static', said.json);
    expect(said.json).toMatchObject({ comparison: 'partial', scenarios: 3, artifacts: 2 });
    const { details } = await copied();
    const [bought, reported] = details;
    expect(bought!.head!.artifacts).toEqual([
      { kind: 'screenshot', path: `data/files/${contentHash(PNG)}/step-1.png`, label: 'step 1' },
    ]);
    expect(reported!.head!.artifacts).toEqual([
      {
        kind: 'input',
        path: expect.stringMatching(/^data\/files\/[0-9a-f]{16}\/page\.html\.txt$/),
        label: 'Input',
        name: 'page.html',
      },
    ]);
    for (const f of everyFileIn(path.join(into, 'data'))) {
      const text = readFileSync(f, 'utf8');
      for (const never of [
        'not for the page',
        'never-published',
        'An unstaged secret',
        'A staged secret',
        'a log line for no one',
        'onload',
      ])
        expect(text, f).not.toContain(never);
    }
  });

  it('keeps an image as it is, and scrubs a file published as text, naming its folder by what it publishes', async () => {
    const { into, details } = await copied();
    const [bought, reported] = details;
    expect(readFileSync(path.join(into, bought!.head!.artifacts[0]!.path))).toEqual(PNG);
    const page = path.join(into, reported!.head!.artifacts[0]!.path);
    expect(readFileSync(page, 'utf8')).toBe(
      '<script>alert(1)</script>\n<!-- built in ~/site from {{checkout}}/src -->\n',
    );
    expect(path.basename(path.dirname(page))).toBe(contentHash(readFileSync(page)));
  });

  it('turns anyone’s home, the home folder and the checkouts, however they are written, into placeholders', async () => {
    const { details } = await copied();
    const log = details[1]!.head!.observed.log!.split('\n');
    expect(log).toEqual([...ANYONES_HOME, ...knownFolders].map(([, shown]) => shown));
  });

  it('turns paths into placeholders in why a scenario didn’t run and in the line too', async () => {
    const { into, details, line } = await copied();
    expect(line).toBe("The base didn't come up (prepare): ~/.cache/pnpm failed");
    expect(details[2]!.notRun).toEqual([
      { side: 'head', step: 'up', says: "web runs in {{checkout}}/apps/web, which isn't there." },
    ]);
    for (const f of everyFileIn(path.join(into, 'data'))) {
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

  it('refuses an observation of the wrong shape before it touches the folder', async () => {
    const broken = realpathSync(scratch({ 'rehearse.yaml': 'base: main\n' }));
    const observation = path.join(broken, '.rehearse', 'compare', 'then', 'head', 'x.json');
    mkdirSync(path.dirname(observation), { recursive: true });
    writeFileSync(observation, JSON.stringify({ v: 1, ok: true, artifacts: 5 }));
    writeFileSync(
      path.join(broken, '.rehearse', 'compare', 'latest.json'),
      JSON.stringify(
        comparisonIn(broken, {
          scenarios: [{ id: 'x.rehearse.yaml', kind: 'file', head: observation }],
          notRun: 'It didn’t come up.',
          line: '1 new',
        }),
      ),
    );
    const into = path.join(scratch(), 'copy');
    const said = await cli(broken, 'stage', '--static', into, '--json');
    expect(said.code).toBe(1);
    expect(said.json).toMatchObject({ error: { code: 'no_comparison' } });
    expect((said.json as { error: { says: string } }).error.says).toContain(observation);
    expect(existsSync(into)).toBe(false);
  });

  it('refuses a flow observation taken before secret fields were hidden in trees', async () => {
    const old = realpathSync(scratch({ 'rehearse.yaml': 'base: main\n' }));
    const observation = path.join(old, '.rehearse', 'compare', 'then', 'head', 'sell.json');
    mkdirSync(path.dirname(observation), { recursive: true });
    writeFileSync(
      observation,
      JSON.stringify({
        v: 1,
        ok: true,
        scenario: refOf('sell.flow.yaml', 'flow'),
        checkout: { path: old, ref: null, commit: null, dirty: false },
        world: null,
        person: null,
        standins: [],
        failures: [],
        broke: null,
        observed: { kind: 'flow', driver: 'browser', said: null, steps: [], errors: [] },
        artifacts: [],
        ms: 1,
        at: '2026-12-04T00:00:00.000Z',
        rehearse: '1.12.0',
        runner: 'flow/3',
      }),
    );
    writeFileSync(
      path.join(old, '.rehearse', 'compare', 'latest.json'),
      JSON.stringify(
        comparisonIn(old, {
          scenarios: [{ id: 'sell.flow.yaml', kind: 'flow', head: observation }],
          notRun: 'It didn’t come up.',
          line: '1 new',
        }),
      ),
    );
    const into = path.join(scratch(), 'copy');
    const said = await cli(old, 'stage', '--static', into, '--json');
    expect(said.code).toBe(1);
    expect(said.json).toMatchObject({ error: { code: 'stale_comparison' } });
    expect(existsSync(into)).toBe(false);
  });

  it('leaves an earlier copy as it was when the page isn’t built', async () => {
    const { into } = await copied();
    const before = everyFileIn(into).map((f) => [f, readFileSync(f, 'utf8')]);
    expect(() =>
      writeStaticCopy(loadManifest(path.join(own, 'rehearse.yaml')), into, {
        head: own,
        base: 'main',
        cwd: own,
        page: scratch(),
      }),
    ).toThrow("The stage's page isn't built");
    expect(everyFileIn(into).map((f) => [f, readFileSync(f, 'utf8')])).toEqual(before);
  });
});
