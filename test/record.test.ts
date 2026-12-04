import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { main } from '../src/cli.ts';
import { flowOf, keyOf, Taking, type KeySeen, type Seen } from '../src/record/index.ts';
import { freePort } from '../src/services/index.ts';
import { cli, meets, scratch } from './helpers.ts';

const WEB = path.join(import.meta.dirname, 'fixtures', 'web');

type Recorded = {
  from: string;
  replaced: boolean;
  steps: Record<string, string>[];
  warnings: { line: number | null; step: number | null; says: string }[];
};

type Ran = { ok: boolean; observed: { steps: { tree: string | null }[] } };

const refusal = (json: unknown) => (json as { error: { code: string; says: string } }).error;

function web(): string {
  const dir = scratch();
  cpSync(WEB, dir, { recursive: true });
  return dir;
}

const lineOf = (dir: string, file: string, line: number) =>
  readFileSync(path.join(dir, file), 'utf8').split('\n')[line - 1];

const pressed = (key: string, more: Partial<KeySeen> = {}): KeySeen => ({
  key,
  code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key,
  control: false,
  alt: false,
  shift: false,
  meta: false,
  inField: false,
  multiline: false,
  choosing: false,
  ...more,
});

describe('keys a person presses', () => {
  it('are named as Playwright names them, and typing in a field is left to the fill', () => {
    expect(keyOf(pressed('Enter'))).toEqual({ as: 'key', key: 'Enter' });
    expect(keyOf(pressed('Tab', { shift: true }))).toEqual({ as: 'key', key: 'Shift+Tab' });
    expect(keyOf(pressed('k', { meta: true }))).toEqual({ as: 'key', key: 'Meta+k' });
    expect(keyOf(pressed('K', { control: true, shift: true }))).toEqual({
      as: 'key',
      key: 'Control+Shift+k',
    });
    expect(keyOf(pressed(' '))).toEqual({ as: 'key', key: 'Space' });
    expect(keyOf(pressed('j'))).toEqual({ as: 'text', text: 'j' });
    expect(keyOf(pressed('a', { inField: true }))).toEqual({ as: 'nothing' });
    expect(keyOf(pressed('Backspace', { inField: true }))).toEqual({ as: 'nothing' });
    expect(keyOf(pressed('v', { inField: true, control: true }))).toEqual({ as: 'nothing' });
    expect(keyOf(pressed('Enter', { inField: true }))).toEqual({ as: 'key', key: 'Enter' });
    expect(keyOf(pressed('Enter', { inField: true, multiline: true }))).toEqual({ as: 'nothing' });
    expect(keyOf(pressed('ArrowDown', { choosing: true }))).toEqual({ as: 'nothing' });
    expect(keyOf(pressed('Shift'))).toEqual({ as: 'nothing' });
    expect(keyOf(pressed('Insert'))).toEqual({ as: 'unknown', key: 'Insert' });
  });
});

describe('what a person does, taken as steps', () => {
  const text = (name: string, value: string | null, secret = false): Seen => ({
    kind: 'text',
    role: 'textbox',
    name,
    value,
    secret,
  });

  it('folds keystrokes into one fill or type, keeps a password out, and names a role only when it must', async () => {
    const taking = new Taking(
      async (name, role) => (name === 'Save' && role === null ? 'many' : 'one'),
      () => undefined,
      (name) => (name === 'Remove' ? 'many' : null),
    );
    for (const value of ['a', 'ad', 'ada']) await taking.take(text('Name', value));
    await taking.take({ kind: 'key', ...pressed('Tab', { inField: true }) });
    await taking.take(text('Password', null, true));
    await taking.take(text('Password', null, true));
    await taking.take({ kind: 'click', role: 'button', name: 'Save' });
    await taking.take({ kind: 'click', role: 'button', name: 'Remove' });
    for (const key of ['g', 'g']) await taking.take({ kind: 'key', ...pressed(key) });
    await taking.take({ kind: 'click', role: '', name: '' });
    expect(taking.taken.map((t) => t.step)).toEqual([
      { fill: 'Name', with: 'ada' },
      { key: 'Tab' },
      { fill: 'Password', with: '<password>' },
      { click: 'Save', role: 'button' },
      { click: 'Remove', role: 'button' },
      { type: 'gg' },
    ]);
    expect(taking.taken.map((t) => t.note)).toEqual([
      null,
      null,
      expect.stringMatching(/^Rehearse never records what is typed in a password field/),
      null,
      expect.stringMatching(/^More than one button is named “Remove”/),
      null,
    ]);
    expect(taking.notes).toEqual([expect.stringMatching(/^After step 6, a click on something with no role/)]);
  });

  it('write the flow with each warning at its step’s line', () => {
    const written = flowOf(
      { name: 'Sign in', service: 'web', piece: null, start: '/login', world: null, person: null },
      [
        { step: { fill: 'Name', with: 'the clerk' }, note: null },
        { step: { role: 'button', click: 'Sign in' }, note: 'Two of them.' },
        { step: { click: 'x'.repeat(121) }, note: null },
        { step: { type: '' }, note: null },
      ],
      [],
    )!;
    expect(written.text).toBe(
      'name: Sign in\nservice: web\nstart: /login\nsteps:\n  - fill: Name\n    with: the clerk\n  - click: Sign in\n    role: button\n',
    );
    expect(written.warnings).toEqual([
      { line: 7, step: 2, says: 'Two of them.' },
      { line: null, step: null, says: expect.stringContaining('up to 120 characters') },
    ]);
  });
});

describe('rehearse record --from-drive', () => {
  it('writes the steps a drive took, leaving out failed steps and looks, as a flow that runs', async () => {
    const dir = web();
    expect((await cli(dir, 'drive', 'start', '--json')).json).toMatchObject({ ok: true });
    try {
      await cli(dir, 'drive', 'fill', '--name', 'Search', '--with', 'pens');
      await cli(dir, 'drive', 'snapshot');
      expect((await cli(dir, 'drive', 'click', '--name', 'Add to baskit')).code).toBe(1);
      await cli(dir, 'drive', 'click', '--name', 'Add to basket', '--role', 'button');
      await cli(dir, 'drive', 'key', 'Escape');
      await cli(dir, 'drive', 'click', '--name', 'Add to basket');
      await cli(dir, 'drive', 'snapshot', '--name', 'Basket', '--role', 'status');
      await cli(dir, 'drive', 'screenshot', path.join(dir, 'basket.png'));
    } finally {
      await cli(dir, 'drive', 'stop');
    }
    const out = await cli(dir, 'record', 'flows/walked.flow.yaml', '--from-drive', '--json');
    expect(out.code).toBe(0);
    meets('record', out.json);
    expect(out.json).toMatchObject({
      file: path.join(dir, 'flows/walked.flow.yaml'),
      from: 'drive',
      replaced: false,
      steps: [
        { fill: 'Search', with: 'pens' },
        { click: 'Add to basket', role: 'button' },
        { key: 'Escape' },
        { click: 'Add to basket' },
        { snapshot: 'Basket', role: 'status' },
      ],
      warnings: [],
    });
    const flow = parse(readFileSync(path.join(dir, 'flows/walked.flow.yaml'), 'utf8')) as unknown;
    meets('flow', flow);
    expect(flow).toMatchObject({ name: 'Walked', service: 'web', world: 'quiet', person: 'owner' });
    const ran = (await cli(dir, 'run', 'flows/walked.flow.yaml', '--json')).json as Ran;
    expect(ran.ok).toBe(true);
    expect(ran.observed.steps.at(-1)!.tree).toBe('- status "Basket": 2 in the basket');
    const again = await cli(
      dir,
      'record',
      'flows/walked.flow.yaml',
      '--from-drive',
      '--force',
      '--name',
      'Two pens',
    );
    expect(again.text).toContain('Left out 1 failed step and 2 looks.');
    expect(again.text).toContain('Run it: rehearse run flows/walked.flow.yaml');
    expect(readFileSync(path.join(dir, 'flows/walked.flow.yaml'), 'utf8')).toMatch(/^name: Two pens\n/);
  });

  it('never keeps what a drive typed in a password field, and fills a select by its option', async () => {
    const dir = web();
    await cli(dir, 'drive', 'start', '--start', '/account');
    try {
      await cli(dir, 'drive', 'fill', '--name', 'Email', '--with', 'ada@example.test');
      await cli(dir, 'drive', 'fill', '--name', 'Password', '--with', 'correct horse');
      const gold = await cli(dir, 'drive', 'fill', '--name', 'Plan', '--with', 'Gold', '--json');
      expect(gold.json).toMatchObject({
        ok: false,
        failure: 'not_found',
        says: '“Plan” has no option “Gold”. It has “Free”, “Team”.',
      });
      await cli(dir, 'drive', 'fill', '--name', 'Plan', '--with', 'Team');
      await cli(dir, 'drive', 'click', '--name', 'Save');
    } finally {
      await cli(dir, 'drive', 'stop');
    }
    expect(readFileSync(path.join(dir, '.rehearse', 'drive-steps.jsonl'), 'utf8')).not.toContain('horse');
    const out = (await cli(dir, 'record', 'flows/account.flow.yaml', '--from-drive', '--json'))
      .json as Recorded;
    expect(out.steps[1]).toEqual({ fill: 'Password', with: '<password>' });
    expect(out.warnings).toEqual([{ line: 9, step: 2, says: expect.stringContaining('password field') }]);
    expect(lineOf(dir, 'flows/account.flow.yaml', 9)).toBe('  - fill: Password');
    const ran = (await cli(dir, 'run', 'flows/account.flow.yaml', '--json')).json as Ran;
    expect(ran.ok).toBe(true);
    expect(ran.observed.steps.at(-1)!.tree).toContain(
      'Saved ada@example.test on the Team plan, with a password',
    );
  });

  it('refuses a file that is there, and a drive with nothing to keep', async () => {
    const dir = web();
    const there = await cli(dir, 'record', 'flows/basket.flow.yaml', '--from-drive', '--json');
    expect(there.code).toBe(1);
    expect(refusal(there.json).code).toBe('exists');
    const none = await cli(dir, 'record', 'flows/new.flow.yaml', '--from-drive', '--json');
    expect(none.code).toBe(1);
    expect(refusal(none.json).code).toBe('no_steps');
    expect(existsSync(path.join(dir, 'flows/new.flow.yaml'))).toBe(false);
    mkdirSync(path.join(dir, '.rehearse'), { recursive: true });
    writeFileSync(
      path.join(dir, '.rehearse', 'drive-steps.jsonl'),
      `${JSON.stringify({ began: { driver: 'browser', service: 'web', piece: null, world: null, person: null, start: null, since: '2026-01-15T12:00:00.000Z' } })}\n${JSON.stringify({ command: { command: 'snapshot', name: null, role: null }, ok: true })}\n`,
    );
    expect(
      refusal((await cli(dir, 'record', 'flows/new.flow.yaml', '--from-drive', '--json')).json).code,
    ).toBe('no_steps');
    expect((await cli(dir, 'record', 'flows/new.flow.yaml', '--from-drive', '--service', 'web')).code).toBe(
      2,
    );
    expect((await cli(dir, 'record', 'flows/new.json', '--from-drive')).code).toBe(2);
  });
});

async function asThePerson(
  dir: string,
  argv: string[],
  act: (page: Page) => Promise<void>,
  steps = 0,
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
  await act(page);
  await allTaken;
  await page.close();
  return done;
}

describe('rehearse record, as a person', () => {
  it('records clicks, fills, a choice and a key by name, keeps a password out, and the flow runs', async () => {
    const dir = web();
    const out = await asThePerson(
      dir,
      ['flows/account.flow.yaml', '--start', '/account', '--json'],
      async (page) => {
        await page.getByRole('textbox', { name: 'Email' }).pressSequentially('ada@example.test');
        await page.getByRole('textbox', { name: 'Password' }).fill('correct horse');
        await page.getByRole('combobox', { name: 'Plan' }).selectOption('Team');
        await page.getByRole('textbox', { name: 'Email' }).press('Enter');
        await page.getByRole('button', { name: 'Save' }).click();
      },
      5,
    );
    expect(out.code).toBe(0);
    meets('record', out.json);
    const recorded = out.json as Recorded;
    expect(recorded.from).toBe('person');
    expect(recorded.steps).toEqual([
      { fill: 'Email', with: 'ada@example.test' },
      { fill: 'Password', with: '<password>' },
      { fill: 'Plan', with: 'Team' },
      { key: 'Enter' },
      { click: 'Save' },
    ]);
    expect(recorded.warnings).toEqual([
      { line: 9, step: 2, says: expect.stringContaining('password field') },
    ]);
    const text = readFileSync(path.join(dir, 'flows/account.flow.yaml'), 'utf8');
    expect(text).not.toContain('horse');
    meets('flow', parse(text));
    expect(text).toMatch(/^name: Account\nservice: web\nstart: \/account\nworld: quiet\nperson: owner\n/);
    const ran = (await cli(dir, 'run', 'flows/account.flow.yaml', '--json')).json as Ran;
    expect(ran.ok).toBe(true);
    expect(ran.observed.steps.at(-1)!.tree).toContain(
      'Saved ada@example.test on the Team plan, with a password',
    );
  });

  it('keeps a step whose role and name more than one element has, and says so at its line', async () => {
    const dir = web();
    const out = await asThePerson(
      dir,
      ['flows/remove.flow.yaml', '--start', '/account'],
      async (page) => {
        await page.getByRole('button', { name: 'Remove' }).first().click();
      },
      1,
    );
    expect(out.code).toBe(0);
    expect(out.text).toContain('flows/remove.flow.yaml:7: More than one button is named “Remove”');
    expect(lineOf(dir, 'flows/remove.flow.yaml', 7)).toBe('  - click: Remove');
  });

  it('refuses when nothing was recorded, and a file that is there before it opens anything', async () => {
    const dir = web();
    const none = await asThePerson(dir, ['flows/none.flow.yaml', '--json'], async () => undefined);
    expect(none.code).toBe(1);
    expect(refusal(none.json).code).toBe('no_steps');
    expect(existsSync(path.join(dir, 'flows/none.flow.yaml'))).toBe(false);
    const there = await asThePerson(dir, ['flows/basket.flow.yaml', '--json'], async () => undefined);
    expect(refusal(there.json).code).toBe('exists');
    expect((await cli(dir, 'services', '--json')).json).toMatchObject({
      services: [{ running: [] }, { running: [] }],
    });
  });
});
