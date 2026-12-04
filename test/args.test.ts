import { describe, expect, it } from 'vitest';
import { many, one, parseArgs } from '../src/args.ts';

const spec = { valued: ['on', 'real'], bare: ['json'] };

describe('a command’s flags', () => {
  it('are read as --name value, --name=value or a bare --flag, until --', () => {
    const args = parseArgs(['a', '--on', 'main', '--real=ai', '--json', '--', '--on'], spec, 'run');
    expect(args.positional).toEqual(['a', '--on']);
    expect(one(args, 'on')).toBe('main');
    expect(one(args, 'real')).toBe('ai');
    expect(args.flags.has('json')).toBe(true);
  });

  it('keep every value of a flag given many times, and one takes the last', () => {
    const args = parseArgs(['--real', 'ai', '--real', 'mail'], spec, 'run');
    expect(many(args, 'real')).toEqual(['ai', 'mail']);
    expect(one(args, 'real')).toBe('mail');
  });

  it('refuse a flag the spec doesn’t name, and say the ones it takes', () => {
    expect(() => parseArgs(['--nope'], spec, 'run')).toThrow(
      'rehearse run takes no `--nope`. It takes --on, --real, --json.',
    );
    expect(() => parseArgs(['--json=yes'], spec, 'run')).toThrow('`--json` takes no value.');
    expect(() => parseArgs(['--on'], spec, 'run')).toThrow('Give `--on` a value.');
  });
});
