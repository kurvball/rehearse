import { closeSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import path from 'node:path';

const READ_LIMIT = 512 * 1024;

export const joined = (...parts: string[]): string => {
  const at = path.posix.normalize(path.posix.join('.', ...parts.filter(Boolean)));
  return at === '.' ? '' : at;
};

export const within = (dir: string, file: string): boolean => dir === '' || file.startsWith(`${dir}/`);

export function readText(file: string): string | null {
  try {
    return statSync(file).size > READ_LIMIT ? null : readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

export function readHead(file: string, bytes: number): string {
  let fd: number | null = null;
  try {
    fd = openSync(file, 'r');
    const buffer = Buffer.alloc(bytes);
    return buffer.subarray(0, readSync(fd, buffer, 0, bytes, 0)).toString('utf8');
  } catch {
    return '';
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

export const isFile = (file: string): boolean => {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
};
