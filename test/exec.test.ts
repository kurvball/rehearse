import { describe, expect, it } from 'vitest';
import { sh, tail } from '../src/exec.ts';
import { scratch } from './helpers.ts';

describe('a shell command', () => {
  it('never throws for a non-zero exit: the caller reads its code', async () => {
    const ran = await sh('echo no >&2; exit 3', { cwd: scratch() });
    expect(ran).toMatchObject({ code: 3, stderr: 'no\n', timedOut: false });
  });

  it('keeps only the end of each stream when told how much to keep', async () => {
    const ran = await sh('printf 0123456789; printf abcdef >&2', { cwd: scratch(), keep: 4 });
    expect(ran.stdout).toBe('6789');
    expect(ran.stderr).toBe('cdef');
  });

  it('says its last few lines on one line, short enough for an error message', () => {
    expect(tail('one\ntwo\nthree\nfour\n')).toBe('two three four');
    expect(tail('a\nb\nc', 2)).toBe('b c');
    expect(tail('x'.repeat(500))).toHaveLength(400);
  });
});
