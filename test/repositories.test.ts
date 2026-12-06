import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { manifestFrom } from '../src/manifest/index.ts';
import { cli, gitIn, meets, scratch } from './helpers.ts';

const said = (dir: string, ...args: string[]): string =>
  gitIn(dir, ...args)
    .toString()
    .trim();

const committed = (dir: string, message: string): string => {
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', message);
  return said(dir, 'rev-parse', 'HEAD');
};

const API = (version: string) => `const fs = require('node:fs');
require('node:http')
  .createServer((req, res) =>
    res.end(
      JSON.stringify({
        version: '${version}',
        prepared: fs.existsSync('prepared.txt'),
        here: fs.realpathSync(process.env.WHERE) === fs.realpathSync(process.cwd()),
      }),
    ),
  )
  .listen(Number(process.argv[2]), '127.0.0.1');
`;

const ID = 'version.hurl#The API says its version';

interface Copy {
  path: string;
  ref: string | null;
  commit: string | null;
  dirty: boolean;
}

interface Ran {
  ok: boolean;
  checkout: { repositories?: Record<string, Copy> };
  observed: { body: { version: string; prepared: boolean; here: boolean } };
}

interface Compared {
  base: { cached?: number; checkout: { repositories?: Record<string, Copy> } };
  head: { checkout: { repositories?: Record<string, Copy> } };
  scenarios: { verdict: string }[];
}

function twoRepositories() {
  const api = scratch({ 'server.cjs': API('one') });
  gitIn(api, 'init', '-q', '-b', 'main');
  const one = committed(api, 'One');
  gitIn(api, 'checkout', '-qb', 'feature');
  writeFileSync(path.join(api, 'server.cjs'), API('two'));
  const two = committed(api, 'Two');
  gitIn(api, 'checkout', '-q', 'main');
  const stage = scratch({
    'rehearse.yaml': `base: main
repositories:
  api:
    from: ../${path.basename(api)}
    prepare: node -e "require('fs').writeFileSync('prepared.txt', 'yes')"
services:
  api:
    repository: api
    up: node server.cjs {{port}}
    port: auto
    env: { WHERE: '{{checkout}}' }
    ready: http://127.0.0.1:{{port}}/
scenarios:
  calls: ['*.hurl']
`,
    'version.hurl': '# The API says its version\nGET {{api}}/\nHTTP 200\n',
    '.gitignore': '.rehearse/\n',
  });
  gitIn(stage, 'init', '-q', '-b', 'main');
  committed(stage, 'The stage');
  gitIn(stage, 'checkout', '-qb', 'change');
  gitIn(stage, 'commit', '-q', '--allow-empty', '-m', 'Nothing changes here');
  return { api, stage, one, two };
}

const left: string[] = [];
afterEach(async () => {
  for (const dir of left.splice(0)) await cli(dir, 'down', '--all');
});

const copiesUnder = (stage: string) => path.join(stage, '.rehearse', 'repositories', 'api');

describe('services from several repositories', () => {
  it('runs a service in a fresh copy of its repository at its base, prepared, never in the folder it comes from', async () => {
    const { api, stage, one } = twoRepositories();
    const ran = await cli(stage, 'run', ID, '--json');
    expect(ran.code, ran.text).toBe(0);
    meets('observation', ran.json);
    const o = ran.json as Ran;
    expect(o.observed.body).toEqual({ version: 'one', prepared: true, here: true });
    const copy = o.checkout.repositories?.api;
    expect(copy).toMatchObject({ ref: 'main', commit: one, dirty: false });
    expect(copy?.path.startsWith(copiesUnder(stage))).toBe(true);
    expect(existsSync(path.join(api, 'prepared.txt'))).toBe(false);
    expect(said(api, 'status', '--porcelain')).toBe('');
    const fork = scratch();
    gitIn(fork, 'clone', '-q', api, '.');
    writeFileSync(path.join(fork, 'server.cjs'), API('four'));
    committed(fork, 'Four');
    const manifest = path.join(stage, 'rehearse.yaml');
    writeFileSync(manifest, readFileSync(manifest, 'utf8').replace(path.basename(api), path.basename(fork)));
    const moved = await cli(stage, 'run', ID, '--json');
    expect(moved.code, moved.text).toBe(0);
    expect((moved.json as Ran).observed.body.version).toBe('four');
  });

  it('runs another commit, or a folder as it is, when --repository names it', async () => {
    const { api, stage, two } = twoRepositories();
    const feature = await cli(stage, 'run', ID, '--repository', 'api=feature', '--json');
    expect(feature.code, feature.text).toBe(0);
    const f = feature.json as Ran;
    expect(f.observed.body.version).toBe('two');
    expect(f.checkout.repositories?.api).toMatchObject({ ref: 'feature', commit: two });
    writeFileSync(path.join(api, 'server.cjs'), API('three'));
    const folder = await cli(stage, 'run', ID, '--repository', `api=${api}`, '--json');
    expect(folder.code, folder.text).toBe(0);
    const d = folder.json as Ran;
    expect(d.observed.body).toEqual({ version: 'three', prepared: false, here: true });
    expect(d.checkout.repositories?.api).toMatchObject({ ref: null, dirty: true });
    const missing = await cli(stage, 'run', ID, '--repository', 'api=nowhere', '--json');
    expect(missing.code).toBe(1);
    expect(missing.text).toContain("nowhere isn't a branch, tag or commit of api");
    const unknown = await cli(stage, 'run', ID, '--repository', 'web=main', '--json');
    expect(unknown.code).toBe(2);
    expect(unknown.text).toContain('There is no repository “web”: the manifest names api.');
    const unnamed = await cli(stage, 'run', ID, '--repository', 'feature', '--json');
    expect(unnamed.code).toBe(2);
    expect(unnamed.text).toContain("--repository takes a repository's name, = and a ref or folder");
    const twice = await cli(stage, 'run', ID, '--repository', 'api=main', '--repository', 'api=feature');
    expect(twice.code).toBe(2);
    expect(twice.text).toContain('--repository names api twice.');
  });

  it('compares a change in another repository, the rest at their base, and keys the cache by every commit', async () => {
    const { api, stage, one, two } = twoRepositories();
    const same = await cli(stage, 'compare', '--json');
    expect(same.code, same.text).toBe(0);
    meets('comparison', same.json);
    expect((same.json as Compared).scenarios.map((s) => s.verdict)).toEqual(['same']);
    const again = (await cli(stage, 'compare', '--json')).json as Compared;
    expect(again.base.cached).toBe(1);
    const changed = await cli(stage, 'compare', '--head-repository', 'api=feature', '--json');
    meets('comparison', changed.json);
    const c = changed.json as Compared;
    expect(c.base.checkout.repositories?.api?.commit).toBe(one);
    expect(c.head.checkout.repositories?.api?.commit).toBe(two);
    expect(c.scenarios.map((s) => s.verdict)).toEqual(['unsaid']);
    gitIn(api, 'reset', '-q', '--hard', 'feature');
    const moved = (await cli(stage, 'compare', '--json')).json as Compared;
    expect(moved.base.cached).toBe(0);
    expect(moved.base.checkout.repositories?.api?.commit).toBe(two);
    const based = (await cli(stage, 'compare', '--base-repository', `api=${one}`, '--json')).json as Compared;
    expect(based.base.cached).toBe(1);
    expect(based.base.checkout.repositories?.api?.commit).toBe(one);
    expect(based.head.checkout.repositories?.api?.commit).toBe(two);
    expect(based.scenarios.map((s) => s.verdict)).toEqual(['unsaid']);
    const typo = await cli(stage, 'compare', '--base-repository', 'web=main', '--json');
    expect(typo.code).toBe(2);
    expect(typo.text).toContain('There is no repository “web”');
    const refused = await cli(stage, 'compare', '--head-repository', 'web=main', '--json');
    expect(refused.code).toBe(2);
    expect(refused.text).toContain('There is no repository “web”: the manifest names api.');
  });

  it('keeps a service up from its copy, refuses to run on it from another, and never cleans the copy away under it', async () => {
    const { stage } = twoRepositories();
    left.push(stage);
    const up = await cli(stage, 'up');
    expect(up.code, up.text).toBe(0);
    const services = await cli(stage, 'services', '--json');
    meets('services', services.json);
    const row = (
      services.json as { services: { name: string; repository: string; running: { root?: string }[] }[] }
    ).services.find((s) => s.name === 'api');
    expect(row?.repository).toBe('api');
    expect(row?.running[0]?.root?.startsWith(copiesUnder(stage))).toBe(true);
    const other = await cli(stage, 'run', ID, '--repository', 'api=feature', '--json');
    expect(other.code).toBe(1);
    expect(other.text).toContain('api is already up from');
    expect(other.text).toContain('rehearse down api');
    const cleaned = await cli(stage, 'clean', '--all');
    expect(cleaned.code, cleaned.text).toBe(0);
    expect(existsSync(row!.running[0]!.root!)).toBe(true);
  });

  it('reads the repositories a manifest names, and refuses a service from one it does not', () => {
    const file = path.join(scratch(), 'rehearse.yaml');
    expect(() =>
      manifestFrom('services:\n  api:\n    up: node server.cjs\n    repository: web\n', file),
    ).toThrow(/The repository “web” isn't declared/);
    const m = manifestFrom(
      'repositories:\n  web: { from: ../web }\n  api: { from: "git@example.com:acme/api.git", base: trunk }\n',
      file,
    );
    expect(m.repositories.web).toEqual({
      name: 'web',
      from: path.resolve(path.dirname(file), '../web'),
      base: null,
      prepare: null,
    });
    expect(m.repositories.api).toMatchObject({ from: 'git@example.com:acme/api.git', base: 'trunk' });
    const scp = manifestFrom('repositories:\n  api: { from: "example.com:acme/api.git" }\n', file);
    expect(scp.repositories.api?.from).toBe('example.com:acme/api.git');
  });

  it('never prints the user and password an address carries', async () => {
    const stage = scratch({
      'rehearse.yaml':
        "repositories:\n  api: { from: 'https://someone:hunter2-secret@127.0.0.1:9/api.git' }\nservices:\n  api: { repository: api, up: node server.cjs }\nscenarios:\n  calls: ['*.hurl']\n",
      'version.hurl': '# The API says its version\nGET {{api}}/\nHTTP 200\n',
    });
    gitIn(stage, 'init', '-q', '-b', 'main');
    committed(stage, 'The stage');
    const ran = await cli(stage, 'run', ID, '--json');
    expect(ran.code).toBe(1);
    expect(ran.text).toContain("Rehearse can't clone api from https://127.0.0.1:9/api.git");
    expect(ran.text).not.toContain('hunter2');
  });
});
