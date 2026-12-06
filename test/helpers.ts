import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { afterAll, afterEach } from 'vitest';
import { main } from '../src/cli.ts';
import { freePort } from '../src/services/index.ts';
import { validate, type SchemaName } from '../src/schema.ts';

const removedAfterEachTest: string[] = [];
const removedAfterAllTests: string[] = [];

const removed = (dir: string) =>
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });

afterEach(() => {
  for (const dir of removedAfterEachTest.splice(0)) removed(dir);
});

afterAll(() => {
  for (const dir of removedAfterAllTests.splice(0)) removed(dir);
});

export function scratch(files: Record<string, string> = {}, keptUntilAllTestsEnd = false): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'rehearse-test-'));
  (keptUntilAllTestsEnd ? removedAfterAllTests : removedAfterEachTest).push(dir);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  }
  return dir;
}

export const cli = (cwd: string, ...argv: string[]) =>
  main(argv, { cwd, env: { ...process.env, REHEARSE_MANIFEST: '' }, progress: () => undefined });

export function meets(name: SchemaName, value: unknown): void {
  const invalid = validate(name, value);
  if (invalid.length)
    throw new Error(`${name}: ${invalid.map((i) => i.says).join('; ')}\n${JSON.stringify(value, null, 2)}`);
}

export function uncompressedZipOf(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const n = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(0, 10);
    c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE(offset, 42);
    locals.push(local, n, data);
    central.push(c, n);
    offset += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const FIXTURES = path.join(import.meta.dirname, 'fixtures');

const gitIn = (dir: string, ...args: string[]) =>
  execFileSync(
    'git',
    ['-C', dir, '-c', 'user.name=Rehearse', '-c', 'user.email=rehearse@example.invalid', ...args],
    { stdio: 'pipe' },
  );

const BRANCH_WITH_ONE_SCENARIO_OF_EACH_VERDICT = 'change';

export function shop(keptUntilAllTestsEnd = false): string {
  const dir = scratch({}, keptUntilAllTestsEnd);
  cpSync(path.join(FIXTURES, 'shop', 'base'), dir, { recursive: true });
  gitIn(dir, 'init', '-q', '-b', 'main');
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'The shop');
  gitIn(dir, 'checkout', '-qb', BRANCH_WITH_ONE_SCENARIO_OF_EACH_VERDICT);
  cpSync(path.join(FIXTURES, 'shop', 'head'), dir, { recursive: true });
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'A change with one of each verdict');
  return dir;
}

export { gitIn };

export function web(keptUntilAllTestsEnd = false): string {
  const dir = scratch({}, keptUntilAllTestsEnd);
  cpSync(path.join(FIXTURES, 'web'), dir, { recursive: true });
  return dir;
}

export async function asThePerson(
  dir: string,
  argv: string[],
  act: (page: Page) => Promise<void>,
  steps = 0,
  heard: string[] = [],
): Promise<Awaited<ReturnType<typeof main>>> {
  const port = await freePort();
  let told = 0;
  let recording!: () => void;
  let taken!: () => void;
  const ready = new Promise<void>((resolve) => (recording = resolve));
  const allTaken = new Promise<void>((resolve) => (taken = resolve));
  if (steps === 0) taken();
  const done = main(['record', ...argv], {
    cwd: dir,
    env: { ...process.env, REHEARSE_MANIFEST: '', REHEARSE_RECORD_CDP_PORT: String(port) },
    progress: (line) => {
      heard.push(line);
      if (line.startsWith('Recording')) recording();
      if (line.startsWith('  ') && ++told === steps) taken();
    },
  });
  if ((await Promise.race([ready.then(() => 'ready'), done.then(() => 'done')])) === 'done') return done;
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const page = browser
    .contexts()
    .flatMap((c) => c.pages())
    .find((p) => p.url().startsWith('http'))!;
  try {
    await act(page);
    await allTaken;
  } finally {
    await page.close();
  }
  return done;
}
