import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { keyOf, type KeySeen } from '../src/record/index.ts';
import { asThePerson, cli, web } from './helpers.ts';

type Recorded = {
  steps: Record<string, string | boolean>[];
  warnings: { line: number | null; step: number | null; says: string }[];
};

type Said = Awaited<ReturnType<typeof cli>>;

const TOKEN = 'web-owner-token-1';

const LOG = ['.rehearse', 'drive-steps.jsonl'];

const everything = (dir: string, file: string, out: Said) =>
  `${readFileSync(path.join(dir, file), 'utf8')}\n${JSON.stringify(out.json)}\n${out.text}`;

const inAField = (key: string, code: string, more: Partial<KeySeen> = {}): KeySeen => ({
  key,
  code,
  control: false,
  alt: false,
  shift: false,
  meta: false,
  inField: true,
  multiline: false,
  choosing: false,
  ...more,
});

describe('a person whose fields become secret after they typed', () => {
  let dir: string;
  let out: Said;
  let recorded: Recorded;
  const heard: string[] = [];

  beforeAll(async () => {
    dir = web(true);
    out = await asThePerson(
      dir,
      ['flows/masks.flow.yaml', '--start', `/masks#${TOKEN}`, '--json'],
      async (page) => {
        for (const [name, text] of [
          ['TOTP', 'totp-secret'],
          ['Recovery code', 'recovery-secret'],
          ['IBAN', 'iban-secret'],
          ['Card number', 'card-secret'],
          ['Expiry', 'expiry-secret'],
          ['Shade', 'shade-secret'],
          ['Access', 'access-secret'],
        ])
          await page.getByRole('textbox', { name, exact: true }).fill(text!);
        await page.getByRole('textbox', { name: 'Word' }).fill('ancestor-secret');
        await page.getByRole('textbox', { name: 'Nickname' }).fill('label-secret');
        await page.getByRole('textbox', { name: 'Motto' }).fill('sheet-secret');
        await page.evaluate(() => {
          document.getElementById('words')!.className = 'hide';
          document.getElementById('nickname-says')!.textContent = 'PIN';
          const sheet = document.createElement('style');
          sheet.textContent = '.later { -webkit-text-security: disc; }';
          document.head.append(sheet);
        });
      },
      10,
      heard,
    );
    recorded = out.json as Recorded;
  });

  it('writes the flow', () => {
    expect(out.code).toBe(0);
  });

  it('takes back what was typed in a field an ancestor’s class, a label or a new stylesheet masks before the window closes', () => {
    expect(recorded.steps.slice(7)).toEqual([
      { fill: 'Word', with: '<password>' },
      { fill: 'Nickname', with: '<password>' },
      { fill: 'Motto', with: '<password>' },
    ]);
    const all = everything(dir, 'flows/masks.flow.yaml', out);
    for (const secret of ['ancestor-secret', 'label-secret', 'sheet-secret'])
      expect(all).not.toContain(secret);
  });

  it('keeps out fields named for one-time codes, recovery codes, IBANs and cards, or masked by a font', () => {
    expect(recorded.steps.slice(0, 7)).toEqual(
      ['TOTP', 'Recovery code', 'IBAN', 'Card number', 'Expiry', 'Shade', 'Access'].map((name) => ({
        fill: name,
        with: '<password>',
      })),
    );
    const all = everything(dir, 'flows/masks.flow.yaml', out);
    for (const secret of [
      'totp',
      'recovery-secret',
      'iban-secret',
      'card-secret',
      'expiry',
      'shade',
      'access-s',
    ])
      expect(all).not.toContain(secret);
  });

  it('keeps a token out of the line that says where it records', () => {
    expect(heard.find((line) => line.startsWith('Recording'))).not.toContain(TOKEN);
  });
});

describe('a drive’s text on disk', () => {
  it('waits for a check before it is written, and is flushed for record --from-drive', async () => {
    const dir = web();
    await cli(dir, 'drive', 'start', '--start', '/masks');
    try {
      await cli(dir, 'drive', 'fill', '--name', 'Note', '--with', 'pending-text');
      expect(readFileSync(path.join(dir, ...LOG), 'utf8')).not.toContain('pending-text');
      const out = (await cli(dir, 'record', 'flows/note.flow.yaml', '--from-drive', '--json'))
        .json as Recorded;
      expect(out.steps).toEqual([{ fill: 'Note', with: 'pending-text' }]);
    } finally {
      await cli(dir, 'drive', 'stop');
    }
  });

  it('is never written when the drive dies before it is checked', async () => {
    const dir = web();
    await cli(dir, 'drive', 'start', '--start', '/masks');
    try {
      await cli(dir, 'drive', 'fill', '--name', 'Note', '--with', 'killed-text');
      const { pid } = JSON.parse(readFileSync(path.join(dir, '.rehearse', 'drive.json'), 'utf8')) as {
        pid: number;
      };
      process.kill(pid, 'SIGKILL');
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(readFileSync(path.join(dir, ...LOG), 'utf8')).not.toContain('killed-text');
      const out = (await cli(dir, 'record', 'flows/note.flow.yaml', '--from-drive', '--json'))
        .json as Recorded;
      expect(out.steps).toEqual([{ fill: 'Note', with: '<not recorded>' }]);
      expect(out.warnings[0]?.says).toContain('stopped');
    } finally {
      await cli(dir, 'drive', 'stop');
      await cli(dir, 'down', '--all');
    }
  });

  it('is taken back when a field in a frame becomes secret', async () => {
    const dir = web();
    await cli(dir, 'drive', 'start', '--start', '/inner');
    try {
      await cli(dir, 'drive', 'key', 'Tab');
      await cli(dir, 'drive', 'type', 'frame-secret');
      await cli(dir, 'drive', 'key', 'Tab');
      await cli(dir, 'drive', 'key', 'Enter');
    } finally {
      await cli(dir, 'drive', 'stop');
    }
    expect(readFileSync(path.join(dir, ...LOG), 'utf8')).not.toContain('frame-secret');
  });
});

describe('keys pressed in a field', () => {
  it('are dropped unless named or held with Control or Meta, and never quoted', () => {
    expect(keyOf(inAField('Dead', 'Quote'))).toEqual({ as: 'nothing' });
    expect(keyOf(inAField('Convert', 'KeyA'))).toEqual({ as: 'nothing' });
    expect(keyOf(inAField('Insert', 'Insert'))).toEqual({ as: 'nothing' });
    expect(keyOf(inAField('Enter', 'Enter'))).toEqual({ as: 'key', key: 'Enter' });
    expect(keyOf(inAField('k', 'KeyK', { control: true }))).toEqual({ as: 'key', key: 'Control+k' });
  });
});
