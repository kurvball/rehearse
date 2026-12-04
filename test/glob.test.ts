import { describe, expect, it } from 'vitest';
import { findFiles, globRoot, globToRegExp } from '../src/scenarios/index.ts';
import { scratch } from './helpers.ts';

describe('globs', () => {
  it('match as the docs say: ** crosses folders, * stays in one', () => {
    const re = globToRegExp('src/**/*.stories.tsx');
    expect(re.test('src/a.stories.tsx')).toBe(true);
    expect(re.test('src/x/y/a.stories.tsx')).toBe(true);
    expect(re.test('src/x/a.test.tsx')).toBe(false);
    expect(globToRegExp('*.hurl').test('a/b.hurl')).toBe(false);
    expect(globToRegExp('**/*.{hurl,yaml}').test('a/b.yaml')).toBe(true);
  });

  it('start walking where the wildcards begin', () => {
    expect(globRoot('apps/api/src/**/*.hurl')).toBe('apps/api/src');
    expect(globRoot('**/*.hurl')).toBe('');
  });

  it('take a backslash to mean the next character as it is', () => {
    const re = globToRegExp('app/\\[id\\]/\\{a,b\\}/\\*/**/*.stories.tsx');
    expect(re.test('app/[id]/{a,b}/*/x/B.stories.tsx')).toBe(true);
    expect(re.test('app/i/a/x/B.stories.tsx')).toBe(false);
    expect(globRoot('app/\\[id\\]/\\*/**/*.hurl')).toBe('app/[id]/*');
    expect(globRoot('app/[id]/**/*.hurl')).toBe('app');
  });

  it('find files under a folder whose name holds glob characters', () => {
    const dir = scratch({ 'app/[id]/a.hurl': '', 'app/i/b.hurl': '' });
    expect(findFiles(dir, ['app/\\[id\\]/**/*.hurl'])).toEqual(['app/[id]/a.hurl']);
  });

  it('find files and skip dependencies and builds', () => {
    const dir = scratch({
      'a/one.hurl': '',
      'a/b/two.hurl': '',
      'node_modules/x/three.hurl': '',
      'dist/four.hurl': '',
    });
    expect(findFiles(dir, ['**/*.hurl'])).toEqual(['a/b/two.hurl', 'a/one.hurl']);
  });
});
