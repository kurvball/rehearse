import { describe, expect, it } from 'vitest';
import { lineOf, verdictOf } from '../src/compare/index.ts';

describe('verdicts', () => {
  it('follow their precedence: fails > new > unsaid > said > same', () => {
    expect(verdictOf({ onBase: true, failsOnHead: true, changed: true, said: 'announced' })).toBe('fails');
    expect(verdictOf({ onBase: false, failsOnHead: false, changed: true, said: null })).toBe('new');
    expect(verdictOf({ onBase: true, failsOnHead: false, changed: true, said: null })).toBe('unsaid');
    expect(verdictOf({ onBase: true, failsOnHead: false, changed: true, said: 'edited' })).toBe('said');
    expect(verdictOf({ onBase: true, failsOnHead: false, changed: false, said: 'announced' })).toBe('same');
  });

  it('read as one line, as a gate shows them', () => {
    expect(
      lineOf({
        same: 11,
        said: 1,
        announced: 1,
        edited: 0,
        unsaid: 5,
        new: 1,
        fails: 1,
        failsOnBoth: 0,
        gone: 0,
        notRun: 0,
      }),
    ).toBe(
      '11 as on the base · 1 new · 1 changed and said so (1 announced) · 5 changed without saying so · 1 fails on the head',
    );
    expect(
      lineOf({
        same: 3,
        said: 0,
        announced: 0,
        edited: 0,
        unsaid: 0,
        new: 0,
        fails: 2,
        failsOnBoth: 2,
        gone: 1,
        notRun: 1,
      }),
    ).toBe('3 as on the base · 2 fail on the head (2 on the base too) · 1 gone · 1 not run');
  });
});
