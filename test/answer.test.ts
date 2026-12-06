import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadManifest } from '../src/manifest/index.ts';
import { recordAnswer } from '../src/stage/index.ts';
import { gitIn, meets, scratch } from './helpers.ts';

describe('an answer a program keeps', () => {
  it('scrubs a token a person’s token: env holds, and finds the checkout from where it was asked', async () => {
    const at = scratch({
      'rehearse.yaml':
        "base: main\npeople:\n  robin: { token: { env: REHEARSE_ROBIN_TOKEN } }\nscenarios:\n  files: ['*.rehearse.yaml']\n",
      'one.rehearse.yaml':
        'name: It says one\nrun: echo 1 > {{output}}/o.txt\noutput:\n  file: o.txt\n  layout: lines\n',
      '.gitignore': '.rehearse\n',
    });
    gitIn(at, 'init', '-q', '-b', 'main');
    gitIn(at, 'add', '-A');
    gitIn(at, 'commit', '-qm', 'One');
    const before = process.env.REHEARSE_ROBIN_TOKEN;
    process.env.REHEARSE_ROBIN_TOKEN = 'robin-token-0123456789';
    const asked = {
      manifest: loadManifest(path.join(at, 'rehearse.yaml')),
      scenario: 'one.rehearse.yaml',
      works: false,
      speaker: { kind: 'agent', name: 'Lead', onBehalfOf: 'Robin' },
      note: 'It took robin-token-0123456789 for a name.',
      checkout: '.',
      cwd: at,
    } as const;
    try {
      const line = await recordAnswer(asked);
      meets('try', line);
      expect(line).toMatchObject({
        note: 'It took {{robin}} for a name.',
        mode: 'head',
        verdict: null,
        base: null,
      });
      expect(readFileSync(path.join(at, '.rehearse', 'tries.jsonl'), 'utf8')).not.toContain('robin-token');
      await expect(recordAnswer({ ...asked, mode: 'sideways' })).rejects.toMatchObject({ code: 'usage' });
    } finally {
      if (before === undefined) delete process.env.REHEARSE_ROBIN_TOKEN;
      else process.env.REHEARSE_ROBIN_TOKEN = before;
    }
  });
});
