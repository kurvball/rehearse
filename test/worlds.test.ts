import { describe, expect, it } from 'vitest';
import { buildWorld, defineWorld, worldChain } from '../src/worlds/index.ts';

describe('worlds in TypeScript', () => {
  const said: string[] = [];
  const empty = defineWorld({ name: 'empty', add: () => void said.push('empty') });
  const org = defineWorld({
    name: 'one-org',
    extends: 'empty',
    add: ({ shared }) => void ((shared.org = 'org-1'), said.push('one-org')),
  });
  const crowded = defineWorld({
    name: 'crowded',
    extends: 'one-org',
    add: ({ shared, url }) => void said.push(`crowded in ${String(shared.org)} at ${url}`),
  });

  it('build root first, each passing on what it made', async () => {
    expect(
      await buildWorld([crowded, org, empty], 'crowded', { url: 'http://x', args: {}, shared: {} }),
    ).toEqual(['empty', 'one-org', 'crowded']);
    expect(said).toEqual(['empty', 'one-org', 'crowded in org-1 at http://x']);
  });

  it('refuse a world that isn’t there, and a circle', () => {
    expect(() => worldChain([org], 'one-org')).toThrow('There is no world “empty”');
    const a = defineWorld({ name: 'a', extends: 'b', add: () => {} });
    const b = defineWorld({ name: 'b', extends: 'a', add: () => {} });
    expect(() => worldChain([a, b], 'a')).toThrow('in a circle');
  });
});
