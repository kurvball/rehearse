import { readdirSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { cli } from './helpers.ts';

const ROOT = path.join(import.meta.dirname, '..');
const FEATURES = readdirSync(path.join(ROOT, 'src', 'stage', 'client', 'features'));

afterAll(async () => {
  await cli(ROOT, 'down', '--all');
});

describe('the stage page’s reach scripts, as flows on Rehearse’s own stage', () => {
  it.each(FEATURES)(
    'reaches %s',
    async (feature) => {
      const out = await cli(ROOT, 'run', `src/stage/client/features/${feature}/reach.ts`, '--json');
      expect(out.json).toMatchObject({ ok: true, failures: [], broke: null });
    },
    180_000,
  );
});
