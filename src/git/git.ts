import { execFileSync } from 'node:child_process';
import { RehearseError, errorText } from '../errors.ts';

export function git(dir: string, args: readonly string[], options: { input?: string } = {}): string {
  try {
    return execFileSync('git', ['-C', dir, ...args], {
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
      ...(options.input !== undefined && { input: options.input }),
    }).trimEnd();
  } catch (error) {
    const said = (error as { stderr?: string }).stderr?.trim().split('\n').at(-1) ?? errorText(error);
    throw new RehearseError('git', `git ${args.join(' ')} failed in ${dir}: ${said}`);
  }
}

export function gitOr(dir: string, args: readonly string[]): string | null {
  try {
    return git(dir, args);
  } catch {
    return null;
  }
}

export const topOf = (dir: string): string | null => gitOr(dir, ['rev-parse', '--show-toplevel']);

export const commitOf = (dir: string, ref = 'HEAD'): string | null =>
  gitOr(dir, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);

export const isDirty = (dir: string): boolean =>
  (gitOr(dir, ['status', '--porcelain', '--untracked-files=no']) ?? '') !== '';
