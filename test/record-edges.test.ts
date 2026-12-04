import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { parse } from 'yaml';
import { beforeAll, describe, expect, it } from 'vitest';
import * as drive from '../src/drive/index.ts';
import { keyOf, type KeySeen } from '../src/record/index.ts';
import { freePort } from '../src/services/index.ts';
import { asThePerson, cli, meets, web } from './helpers.ts';

type Recorded = {
  steps: Record<string, string | boolean>[];
  warnings: { line: number | null; step: number | null; says: string }[];
};

type Said = Awaited<ReturnType<typeof cli>>;

type Ran = { ok: boolean; observed: { steps: { tree: string | null }[] } };

const CLI = path.join(import.meta.dirname, '..', 'src', 'cli.ts');

const pressed = (key: string, code: string, more: Partial<KeySeen> = {}): KeySeen => ({
  key,
  code,
  control: false,
  alt: false,
  shift: false,
  meta: false,
  inField: false,
  multiline: false,
  choosing: false,
  ...more,
});

const everything = (dir: string, file: string, out: Said) =>
  `${readFileSync(path.join(dir, file), 'utf8')}\n${JSON.stringify(out.json)}\n${out.text}`;

const warningAt = (r: Recorded, step: number) => r.warnings.find((w) => w.step === step)?.says ?? '';

describe('a person whose secrets Rehearse can’t see or can’t trust', () => {
  let dir: string;
  let out: Said;
  let recorded: Recorded;

  beforeAll(async () => {
    dir = web(true);
    out = await asThePerson(
      dir,
      ['flows/secrets.flow.yaml', '--start', '/profile', '--json'],
      async (page) => {
        await page.getByRole('button', { name: 'Show password' }).click();
        await page.getByRole('textbox', { name: 'Password', exact: true }).fill('hunter22');
        await page.getByRole('textbox', { name: 'Code', exact: true }).fill('123456');
        await page.getByRole('textbox', { name: 'Sign-in' }).fill('abc123');
        await page.getByRole('textbox', { name: 'Account pin' }).fill('4321');
        await page.locator('vault-key').click();
        await page.keyboard.type('s3cr3t!');
        await page.locator('iframe').contentFrame().getByRole('textbox', { name: 'Card code' }).fill('999');
      },
      6,
    );
    recorded = out.json as Recorded;
  });

  it('writes the flow', () => {
    expect(out.code).toBe(0);
    meets('record', out.json);
  });

  it('keeps a password out after it was shown as text', () => {
    expect(recorded.steps.slice(0, 2)).toEqual([
      { click: 'Show password' },
      { fill: 'Password', with: '<password>' },
    ]);
    expect(warningAt(recorded, 2)).toContain('password field');
    expect(everything(dir, 'flows/secrets.flow.yaml', out)).not.toContain('hunter22');
  });

  it('keeps out a field whose autocomplete or name says it holds a secret', () => {
    expect(recorded.steps.slice(2, 5)).toEqual([
      { fill: 'Code', with: '<password>' },
      { fill: 'Sign-in', with: '<password>' },
      { fill: 'Account pin', with: '<password>' },
    ]);
    const all = everything(dir, 'flows/secrets.flow.yaml', out);
    for (const secret of ['123456', 'abc123', '4321']) expect(all).not.toContain(secret);
  });

  it('writes a placeholder for what was typed where it can’t see the field', () => {
    expect(recorded.steps[5]).toEqual({ type: '<not recorded>' });
    expect(warningAt(recorded, 6)).toContain('couldn’t see the field');
    expect(everything(dir, 'flows/secrets.flow.yaml', out)).not.toContain('s3cr3t');
  });

  it('says what was done in a frame was left out', () => {
    expect(recorded.steps).toHaveLength(6);
    expect(recorded.warnings.find((w) => w.step === null)?.says).toMatch(/frame “Card”/);
    expect(everything(dir, 'flows/secrets.flow.yaml', out)).not.toContain('999');
  });
});

describe('a person whose steps are easy to take wrong', () => {
  let recorded: Recorded;

  beforeAll(async () => {
    const dir = web(true);
    const out = await asThePerson(
      dir,
      ['flows/profile.flow.yaml', '--start', '/profile', '--json'],
      async (page) => {
        await page.getByRole('textbox', { name: 'Nickname' }).first().fill('Casa');
        await page.getByRole('textbox', { name: 'Nickname' }).last().fill('Office');
        await page.locator('input[name=unlabeled]').fill('hello there');
        await page.getByRole('cell', { name: 'A-1' }).click();
        await page.getByRole('textbox', { name: 'Notes' }).fill('x'.repeat(2_500));
        await page.getByRole('combobox', { name: 'Size' }).selectOption({ index: 1 });
        await page.getByRole('listbox', { name: 'Extras' }).selectOption(['Gift wrap', 'Card']);
        await page.getByRole('link', { name: 'Back to the shop' }).first().click();
      },
      6,
    );
    expect(out.code).toBe(0);
    recorded = out.json as Recorded;
  });

  it('keeps two fields with one name as two steps, and says the name doesn’t tell them apart', () => {
    expect(recorded.steps.slice(0, 2)).toEqual([
      { fill: 'Nickname', role: 'textbox', with: 'Casa' },
      { fill: 'Nickname', role: 'textbox', with: 'Office' },
    ]);
    expect(warningAt(recorded, 1)).toContain('More than one textbox is named “Nickname”');
    expect(warningAt(recorded, 2)).toContain('More than one textbox is named “Nickname”');
  });

  it('leaves out what was typed in a field with no name, and says what it was', () => {
    expect(recorded.steps.some((s) => s.type !== undefined)).toBe(false);
    expect(recorded.warnings.find((w) => w.step === null)?.says).toMatch(
      /After step 2, “hello there” was typed into a field with no name/,
    );
  });

  it('leaves out a click on a plain table cell', () => {
    expect(recorded.steps.some((s) => s.click === 'A-1')).toBe(false);
  });

  it('keeps text longer than 2,000 characters', () => {
    expect(recorded.steps[2]).toEqual({ fill: 'Notes', with: 'x'.repeat(2_500) });
  });

  it('says when an option’s label doesn’t pick one, and when more than one option was chosen', () => {
    expect(recorded.steps.slice(3, 5)).toEqual([
      { fill: 'Size', with: 'Large' },
      { fill: 'Extras', with: 'Gift wrap' },
    ]);
    expect(warningAt(recorded, 4)).toContain('More than one option of “Size” is labelled “Large”');
    expect(warningAt(recorded, 5)).toContain('more than one option chosen');
  });

  it('checks the name of a link that leaves the page against the page it left', () => {
    expect(recorded.steps[5]).toEqual({ click: 'Back to the shop', role: 'link' });
    expect(warningAt(recorded, 6)).toContain('More than one link is named “Back to the shop”');
  });
});

describe('keys a person presses in a field', () => {
  it('are text when Alt or AltGr makes a character, and a shortcut when it doesn’t', () => {
    expect(keyOf(pressed('@', 'Digit2', { control: true, alt: true, inField: true }))).toEqual({
      as: 'nothing',
    });
    expect(keyOf(pressed('˚', 'KeyK', { alt: true, inField: true }))).toEqual({ as: 'nothing' });
    expect(keyOf(pressed('˚', 'KeyK', { alt: true }))).toEqual({ as: 'text', text: '˚' });
    expect(keyOf(pressed('k', 'KeyK', { alt: true }))).toEqual({ as: 'key', key: 'Alt+k' });
    expect(keyOf(pressed('k', 'KeyK', { control: true, inField: true }))).toEqual({
      as: 'key',
      key: 'Control+k',
    });
  });
});

describe('a drive whose text Rehearse can’t trust', () => {
  let dir: string;
  let log: string;

  beforeAll(async () => {
    dir = web(true);
    await cli(dir, 'drive', 'start', '--start', '/profile');
    try {
      expect((await cli(dir, 'drive', 'click', '--name', 'Door code')).code).toBe(0);
      await cli(dir, 'drive', 'type', '7777');
      await cli(dir, 'drive', 'key', 'Tab');
      await cli(dir, 'drive', 'type', '8888');
      await cli(dir, 'drive', 'click', '--name', 'Show password');
      await cli(dir, 'drive', 'fill', '--name', 'Password', '--with', '5555');
      expect((await cli(dir, 'drive', 'fill', '--name', 'Nowhere', '--with', '6666')).code).toBe(1);
    } finally {
      await cli(dir, 'drive', 'stop');
    }
    log = readFileSync(path.join(dir, '.rehearse', 'drive-steps.jsonl'), 'utf8');
  });

  it('logs no text typed into a password inside a shadow root or a frame', () => {
    expect(log).not.toContain('7777');
    expect(log).not.toContain('8888');
  });

  it('logs no text filled into a password shown as text', () => {
    expect(log).not.toContain('5555');
  });

  it('logs no text of a fill that failed', () => {
    expect(log).not.toContain('6666');
  });

  it('writes a placeholder for each, with a warning at its line', async () => {
    const out = (await cli(dir, 'record', 'flows/door.flow.yaml', '--from-drive', '--json')).json as Recorded;
    expect(out.steps).toEqual([
      { click: 'Door code' },
      { type: '<password>' },
      { key: 'Tab' },
      { type: '<password>' },
      { click: 'Show password' },
      { fill: 'Password', with: '<password>' },
    ]);
    expect(out.warnings.map((w) => w.step)).toEqual([2, 4, 6]);
  });
});

describe('a drive through a service’s own driver', () => {
  it('logs no text it typed, and writes a placeholder with a warning', async () => {
    const dir = web();
    await cli(dir, 'drive', 'start', '--service', 'desk');
    try {
      await cli(dir, 'drive', 'type', 'hello desk');
    } finally {
      await cli(dir, 'drive', 'stop');
    }
    expect(readFileSync(path.join(dir, '.rehearse', 'drive-steps.jsonl'), 'utf8')).not.toContain(
      'hello desk',
    );
    const out = (await cli(dir, 'record', 'flows/desk.flow.yaml', '--from-drive', '--json')).json as Recorded;
    expect(out.steps).toEqual([{ type: '<not recorded>' }]);
    expect(out.warnings).toEqual([{ line: 5, step: 1, says: expect.stringContaining('own driver') }]);
  });
});

describe('text with {{…}} in it, and a person’s token', () => {
  it('replays recorded text as typed, and the signed-in person’s token as {{token}}', async () => {
    const dir = web();
    await cli(dir, 'drive', 'start');
    try {
      await cli(dir, 'drive', 'fill', '--name', 'Search', '--with', 'Hi {{token}}');
      await cli(dir, 'drive', 'fill', '--name', 'Search', '--with', 'web-owner-token-1');
    } finally {
      await cli(dir, 'drive', 'stop');
    }
    expect(readFileSync(path.join(dir, '.rehearse', 'drive-steps.jsonl'), 'utf8')).not.toContain(
      'web-owner-token-1',
    );
    const out = (await cli(dir, 'record', 'flows/tokens.flow.yaml', '--from-drive', '--json'))
      .json as Recorded;
    expect(out.steps).toEqual([
      { fill: 'Search', with: 'Hi {{token}}', literal: true },
      { fill: 'Search', with: '{{token}}' },
    ]);
    meets('flow', parse(readFileSync(path.join(dir, 'flows/tokens.flow.yaml'), 'utf8')));
    const ran = (await cli(dir, 'run', 'flows/tokens.flow.yaml', '--json')).json as Ran;
    expect(ran.ok).toBe(true);
    expect(ran.observed.steps[1]!.tree).toMatch(/searchbox "Search": "?Hi \{\{token\}\}/);
    expect(ran.observed.steps[2]!.tree).toMatch(/searchbox "Search": "?\{\{owner\}\}/);
  });

  it('keeps out text that holds another person’s token, or a token typed where it can’t be filled in', () => {
    const tokens = { owner: 'owner-token-123', clerk: 'clerk-token-456' };
    const kept = (drive as unknown as Record<string, unknown>).keptText as (
      text: string,
      tokens: Record<string, string>,
      person: string | null,
      fillsIn: boolean,
    ) => unknown;
    expect(kept('as owner-token-123', tokens, 'owner', true)).toEqual({
      text: 'as {{token}}',
      fillsIn: true,
    });
    expect(kept('as clerk-token-456', tokens, 'owner', true)).toBeNull();
    expect(kept('as owner-token-123', tokens, 'owner', false)).toBeNull();
    expect(kept('{{x}} owner-token-123', tokens, 'owner', true)).toBeNull();
    expect(kept('plain', tokens, 'owner', true)).toEqual({ text: 'plain', fillsIn: false });
  });
});

describe('Ctrl-C while a recording ends', () => {
  it('waits until the flow is written, however often it is pressed', async () => {
    const dir = web();
    const port = await freePort();
    const child = spawn(process.execPath, [CLI, 'record', 'flows/save.flow.yaml', '--start', '/account'], {
      cwd: dir,
      env: { ...process.env, REHEARSE_MANIFEST: '', REHEARSE_RECORD_CDP_PORT: String(port) },
    });
    let said = '';
    const until = (words: string) =>
      new Promise<void>((resolve) => {
        const look = () => said.includes(words) && resolve();
        child.stderr.on('data', (d: Buffer) => {
          said += d.toString('utf8');
          look();
        });
        look();
      });
    const exited = new Promise<number | null>((resolve) => child.on('exit', (code) => resolve(code)));
    await until('Recording');
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    const page = browser
      .contexts()
      .flatMap((c) => c.pages())
      .find((p) => p.url().startsWith('http'))!;
    await page.getByRole('button', { name: 'Save' }).click();
    await until('click “Save”');
    child.kill('SIGINT');
    await new Promise((resolve) => setTimeout(resolve, 30));
    child.kill('SIGINT');
    expect(await exited).toBe(0);
    expect(existsSync(path.join(dir, 'flows/save.flow.yaml'))).toBe(true);
    expect((await cli(dir, 'services', '--json')).json).toMatchObject({
      services: [{ running: [] }, { running: [] }],
    });
  });
});
