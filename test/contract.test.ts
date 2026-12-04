import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Comparison } from '../src/compare/index.ts';
import { cli, gitIn, meets, scratch } from './helpers.ts';

const scenario = (value: number, contract: boolean) =>
  [
    'name: The status, as --json prints it',
    ...(contract ? ['contract: true'] : []),
    `run: echo '{"v":1,"count":${value}}' > {{output}}/status.json`,
    'output:',
    '  file: status.json',
    '  layout: json',
    '',
  ].join('\n');

function repository(base: { contract: boolean }, head: { contract: boolean }) {
  const dir = scratch({
    'rehearse.yaml': "checkout: .\nscenarios:\n  files: ['*.rehearse.yaml']\n",
    '.gitignore': '.rehearse\n',
    'status.rehearse.yaml': scenario(1, base.contract),
  });
  gitIn(dir, 'init', '-q', '-b', 'main');
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'The status');
  gitIn(dir, 'checkout', '-qb', 'change');
  writeFileSync(path.join(dir, 'status.rehearse.yaml'), scenario(2, head.contract));
  gitIn(dir, 'commit', '-qam', 'The count and its scenario change together');
  return dir;
}

const compared = async (dir: string, ...more: string[]) => {
  const out = await cli(dir, 'compare', '--base', 'main', ...more, '--json');
  meets('comparison', out.json);
  return { code: out.code, entry: (out.json as Comparison).scenarios[0]! };
};

describe('a contract scenario', () => {
  it('whose output and definition change together is unsaid until something announces it', async () => {
    const dir = repository({ contract: true }, { contract: true });
    const quiet = await compared(dir);
    expect(quiet.code).toBe(1);
    expect(quiet.entry).toMatchObject({ verdict: 'unsaid', edited: true, said: null });
    const text = await cli(dir, 'compare', '--base', 'main');
    expect(text.text).toContain('its definition was edited too, but it is a contract: announce what changed');
    const said = await compared(dir, '--said', 'status.rehearse.yaml');
    expect(said.code).toBe(0);
    expect(said.entry).toMatchObject({ verdict: 'said', said: 'announced', edited: true });
  });

  it('stays one when the change takes contract: true away', async () => {
    const dir = repository({ contract: true }, { contract: false });
    expect((await compared(dir)).entry.verdict).toBe('unsaid');
  });

  it('is not one by default: editing a scenario still says its change', async () => {
    const dir = repository({ contract: false }, { contract: false });
    const edited = await compared(dir);
    expect(edited.code).toBe(0);
    expect(edited.entry).toMatchObject({ verdict: 'said', said: 'edited' });
  });
});

function changed(base: Record<string, string>, onHead: (dir: string) => void) {
  const dir = scratch({ '.gitignore': '.rehearse\n', ...base });
  gitIn(dir, 'init', '-q', '-b', 'main');
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'The base');
  gitIn(dir, 'checkout', '-qb', 'change');
  onHead(dir);
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'The change');
  return dir;
}

const MANIFEST = "checkout: .\nscenarios:\n  files: ['*.rehearse.yaml']\n";

describe('a contract’s protection, moved out of the way', () => {
  it('counts an edit that blanks the output as a change to announce', async () => {
    const dir = changed({ 'rehearse.yaml': MANIFEST, 'status.rehearse.yaml': scenario(1, true) }, (d) =>
      writeFileSync(path.join(d, 'status.rehearse.yaml'), `${scenario(2, true)}setAside:\n  keys: ['.*']\n`),
    );
    const quiet = await compared(dir);
    expect(quiet.code).toBe(1);
    expect(quiet.entry).toMatchObject({ verdict: 'unsaid', edited: true });
    expect(quiet.entry.differences).toEqual([
      { path: 'its definition', base: 'as on the base', head: 'edited', count: 1 },
    ]);
    expect((await compared(dir, '--said', 'status.rehearse.yaml')).code).toBe(0);
  });

  it('counts new set-aside rules in rehearse.yaml as a change to every contract, and to nothing else', async () => {
    const plain = scenario(1, false).replace('The status', 'The plain status');
    const dir = changed(
      { 'rehearse.yaml': MANIFEST, 'status.rehearse.yaml': scenario(1, true), 'plain.rehearse.yaml': plain },
      (d) => writeFileSync(path.join(d, 'rehearse.yaml'), `${MANIFEST}setAside:\n  keys: ['^count$']\n`),
    );
    const out = await cli(dir, 'compare', '--base', 'main', '--json');
    meets('comparison', out.json);
    const byId = Object.fromEntries((out.json as Comparison).scenarios.map((s) => [s.scenario.id, s]));
    expect(out.code).toBe(1);
    expect(byId['status.rehearse.yaml']).toMatchObject({ verdict: 'unsaid' });
    expect(byId['status.rehearse.yaml']!.differences[0]!.path).toBe('set-aside rules in rehearse.yaml');
    expect(byId['plain.rehearse.yaml']).toMatchObject({ verdict: 'same' });
  });

  it('needs an announcement for a contract that is gone from the head, as a rename leaves it', async () => {
    const dir = changed({ 'rehearse.yaml': MANIFEST, 'status.rehearse.yaml': scenario(1, true) }, (d) => {
      gitIn(d, 'mv', 'status.rehearse.yaml', 'renamed.rehearse.yaml');
      writeFileSync(path.join(d, 'renamed.rehearse.yaml'), scenario(2, true));
    });
    const quiet = await cli(dir, 'compare', '--base', 'main', '--json');
    meets('comparison', quiet.json);
    expect(quiet.code).toBe(1);
    expect((quiet.json as Comparison).gone).toEqual([
      expect.objectContaining({ id: 'status.rehearse.yaml', contract: true }),
    ]);
    expect((await cli(dir, 'compare', '--base', 'main')).text).toContain(
      'a contract: announce it if it was meant',
    );
    expect(
      (await cli(dir, 'compare', '--base', 'main', '--said', 'status.rehearse.yaml', '--json')).code,
    ).toBe(0);
  });

  it('leaves a rename of an ordinary scenario as it was', async () => {
    const dir = changed({ 'rehearse.yaml': MANIFEST, 'status.rehearse.yaml': scenario(1, false) }, (d) =>
      gitIn(d, 'mv', 'status.rehearse.yaml', 'renamed.rehearse.yaml'),
    );
    expect((await cli(dir, 'compare', '--base', 'main', '--json')).code).toBe(0);
  });
});
