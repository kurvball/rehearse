import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { endTree, sh, shellFor, shUnder, tail, type Machine } from '../src/exec.ts';
import { alive } from '../src/services/index.ts';
import { scratch } from './helpers.ts';

const windows = (gitsSh: string | null, env: NodeJS.ProcessEnv = {}): Machine => ({
  platform: 'win32',
  env,
  gitsSh: () => gitsSh,
});

const until = async (yes: () => boolean, ms = 10_000): Promise<boolean> => {
  const begun = Date.now();
  while (!yes() && Date.now() - begun < ms) await new Promise((resolve) => setTimeout(resolve, 50));
  return yes();
};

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

  it('is ended with everything it started when it runs out of time', async () => {
    const dir = scratch();
    const ran = await sh(
      `node -e "require('fs').writeFileSync('pid', String(process.pid)); setInterval(() => {}, 1000)"`,
      {
        cwd: dir,
        timeoutMs: 5_000,
      },
    );
    expect(ran.timedOut).toBe(true);
    const pid = Number(readFileSync(path.join(dir, 'pid'), 'utf8'));
    expect(await until(() => !alive(pid))).toBe(true);
  });

  it('says its last few lines on one line, short enough for an error message', () => {
    expect(tail('one\ntwo\nthree\nfour\n')).toBe('two three four');
    expect(tail('a\nb\nc', 2)).toBe('b c');
    expect(tail('x'.repeat(500))).toHaveLength(400);
  });
});

describe('the shell a command runs in', () => {
  it("is /bin/sh for a service, and the person's own shell for other commands, unless it is fish", () => {
    const linux = (SHELL?: string): Machine => ({ platform: 'linux', env: { SHELL }, gitsSh: () => null });
    expect(shellFor('pnpm dev', {}, linux('/bin/zsh'))).toEqual({
      file: '/bin/sh',
      args: ['-c', 'pnpm dev'],
      verbatim: false,
    });
    expect(shellFor('pnpm dev', { theirs: true }, linux('/bin/zsh')).file).toBe('/bin/zsh');
    expect(shellFor('pnpm dev', { theirs: true }, linux('/usr/bin/fish')).file).toBe('/bin/sh');
    expect(shellFor('pnpm dev', { theirs: true }, linux()).file).toBe('/bin/sh');
  });

  it("is Git's sh on Windows, whichever shell the person uses", () => {
    const gitsSh = 'C:\\Program Files\\Git\\bin\\sh.exe';
    for (const theirs of [false, true])
      expect(shellFor('PORT=3000 pnpm dev', { theirs }, windows(gitsSh, { SHELL: '/usr/bin/bash' }))).toEqual(
        {
          file: gitsSh,
          args: ['-c', 'PORT=3000 pnpm dev'],
          verbatim: false,
        },
      );
  });

  it("is cmd.exe on Windows without Git's sh, given the command as cmd.exe reads it", () => {
    expect(shellFor('pnpm dev', {}, windows(null, { ComSpec: 'C:\\Windows\\system32\\cmd.exe' }))).toEqual({
      file: 'C:\\Windows\\system32\\cmd.exe',
      args: ['/d', '/s', '/c', '"pnpm dev"'],
      verbatim: true,
    });
    expect(shellFor('pnpm dev', {}, windows(null)).file).toBe('cmd.exe');
  });

  it("is found in Git's own folder, a few levels above its exec path, or not at all", () => {
    const above = scratch();
    const git = path.join(above, 'a', 'Git');
    const execPath = path.join(git, 'mingw64', 'libexec', 'git-core');
    mkdirSync(execPath, { recursive: true });
    mkdirSync(path.join(above, 'bin'), { recursive: true });
    writeFileSync(path.join(above, 'bin', 'sh.exe'), '');
    expect(shUnder(execPath)).toBeNull();
    mkdirSync(path.join(git, 'bin'), { recursive: true });
    writeFileSync(path.join(git, 'bin', 'sh.exe'), '');
    expect(shUnder(execPath)).toBe(path.join(git, 'bin', 'sh.exe'));
  });
});

describe('ending a process', () => {
  it('ends what it started too', async () => {
    const dir = scratch();
    const shell = shellFor(
      `node -e "require('fs').writeFileSync('pid', String(process.pid)); setInterval(() => {}, 1000)"`,
    );
    const child = spawn(shell.file, shell.args, {
      cwd: dir,
      stdio: 'ignore',
      detached: true,
      windowsHide: true,
      windowsVerbatimArguments: shell.verbatim,
    });
    const file = path.join(dir, 'pid');
    const started = await until(() => {
      try {
        return Number(readFileSync(file, 'utf8')) > 0;
      } catch {
        return false;
      }
    });
    expect(started).toBe(true);
    const grandchild = Number(readFileSync(file, 'utf8'));
    endTree(child.pid!, 'SIGTERM');
    expect(await until(() => !alive(grandchild) && !alive(child.pid!))).toBe(true);
  });
});
