import { describe, expect, it } from 'vitest';
import {
  jsonDifferences,
  lineHunks,
  textDifferences,
  noCounts,
  noRules,
  setAsideJson,
  setAsideText,
  type Rules,
} from '../src/compare/index.ts';

const aside = (v: unknown, rules: Partial<Rules> = {}) =>
  setAsideJson(v, { ...noRules(), ...rules }, noCounts());
const same = (a: unknown, b: unknown, rules: Partial<Rules> = {}) =>
  jsonDifferences(aside(a, rules), aside(b, rules)).length === 0;

describe('what is set aside', () => {
  it('sets aside UUIDs, generated ids, ISO times and opaque tokens, as the calls spike did', () => {
    expect(
      same(
        { correlationId: '9b2f6a1e-1c1d-4c4e-9a52-0f6b1d2c3e4f' },
        { correlationId: '0f6b1d2c-1c1d-4c4e-9a52-9b2f6a1e3e4f' },
      ),
    ).toBe(true);
    expect(same({ observedAt: '2026-12-03T14:00:00Z' }, { observedAt: '2026-12-03T14:00:01.123Z' })).toBe(
      true,
    );
    expect(same({ nextCursor: 'abc' }, { nextCursor: 'xyz' })).toBe(true);
    expect(same({ id: 'k3Fz9QpL2mXa7Rt0' }, { id: 'Zx8Lq1Wm4Np7Tb2C' })).toBe(true);
    expect(same({ id: 41 }, { id: 42 })).toBe(true);
  });

  it('still compares what only looks like an id or a time (the review’s counter-examples)', () => {
    expect(same({ roleId: 'owner' }, { roleId: 'member' })).toBe(false);
    expect(same({ items: ['b', 'a'] }, { items: ['a', 'b'] })).toBe(false);
    const sha = (c: string) => c.repeat(64);
    expect(same({ checksum: sha('a') }, { checksum: sha('b') })).toBe(false);
    expect(same({ quantity: 3 }, { quantity: 4 })).toBe(false);
  });

  it('sets order aside only when a scenario says unordered, and counts it', () => {
    const counts = noCounts();
    const rules = { ...noRules(), unordered: true };
    expect(
      jsonDifferences(setAsideJson(['b', 'a'], rules, counts), setAsideJson(['a', 'b'], rules, noCounts())),
    ).toEqual([]);
    expect(counts.order).toBe(1);
  });

  it('keeps what the manifest says to keep, and sets aside what it adds', () => {
    expect(
      same(
        { expiresAt: '2026-12-03T15:00:00Z' },
        { expiresAt: '2027-01-03T15:00:00Z' },
        { keep: ['$.expiresAt'] },
      ),
    ).toBe(false);
    expect(same({ build: 'b-1' }, { build: 'b-2' }, { keys: [/^build$/] })).toBe(true);
  });

  it('sets aside ids, times and relative times inside text, and counts them', () => {
    const counts = noCounts();
    const text = 'Job 9b2f6a1e-1c1d-4c4e-9a52-0f6b1d2c3e4f ran at 2026-12-03T14:00:00Z, 3 minutes ago';
    expect(setAsideText(text, noRules(), counts)).toBe('Job ‹id› ran at ‹time›, ‹time›');
    expect(counts).toMatchObject({ ids: 1, times: 2 });
  });

  it('sorts an unordered array the same whatever order its objects’ keys come in', () => {
    expect(same([{ a: 2 }, { b: 1, a: 1 }], [{ a: 2 }, { a: 1, b: 1 }], { unordered: true })).toBe(true);
  });
});

describe('differences', () => {
  it('fold indices and count one change in many places once', () => {
    expect(jsonDifferences({ items: [{ c: [1] }, { c: [2] }] }, { items: [{ c: [] }, { c: [] }] })).toEqual([
      { path: '$.items[*].c', base: '[1]', head: '[]', count: 2 },
    ]);
  });

  it('align lines, so one inserted line is one change', () => {
    expect(lineHunks(['a', 'b', 'c'], ['a', 'x', 'b', 'c'])).toEqual([{ at: 2, removed: [], added: ['x'] }]);
    expect(textDifferences('a\nb', 'a\nc', 'tree')).toEqual([
      { path: 'tree line 2', base: '"b"', head: '"c"', count: 1 },
    ]);
  });

  it('compare texts too long to align line by line, so one inserted line there changes every line after it', () => {
    const lines = Array.from({ length: 2001 }, (_, i) => `line ${i}`);
    expect(lineHunks(lines, ['new', ...lines])).toHaveLength(2002);
    const fewer = lines.slice(0, 1000);
    expect(lineHunks(fewer, ['new', ...fewer])).toEqual([{ at: 1, removed: [], added: ['new'] }]);
  });
});
