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
