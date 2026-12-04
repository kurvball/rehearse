import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import * as drive from '../src/drive/index.ts';
import * as record from '../src/record/index.ts';
import type { Seen } from '../src/record/index.ts';
import { asThePerson, cli, web } from './helpers.ts';

type Recorded = {
  steps: Record<string, string | boolean>[];
  warnings: { line: number | null; step: number | null; says: string }[];
};

type Said = Awaited<ReturnType<typeof cli>>;

const TOKEN = 'web-owner-token-1';

const everything = (dir: string, file: string, out: Said) =>
  `${readFileSync(path.join(dir, file), 'utf8')}\n${JSON.stringify(out.json)}\n${out.text}`;

describe('a person on fields Rehearse can’t call plain', () => {
  let dir: string;
  let out: Said;
  let recorded: Recorded;

  beforeAll(async () => {
    dir = web(true);
    out = await asThePerson(
      dir,
      ['flows/vault.flow.yaml', '--start', `/vault#${TOKEN}`, '--json'],
      async (page) => {
        await page.getByRole('textbox', { name: 'Memo' }).click();
        await page.keyboard.type('memo-secret');
        await page.locator('secure-box').click();
        await page.keyboard.type('closed-secret');
        await page.getByRole('textbox', { name: 'Answer' }).fill('blue-answer');
        await page.getByRole('button', { name: 'Done' }).click();
        await page.getByRole('button', { name: 'Show vault' }).click();
        await page.getByRole('textbox', { name: 'Vault' }).fill('swap-secret');
        await page.getByRole('textbox', { name: 'API key' }).fill('key-secret');
        await page.getByRole('textbox', { name: 'Card' }).fill('code-secret');
        await page.getByRole('textbox', { name: 'Extra' }).fill('verify-secret');
        await page.getByRole('textbox', { name: 'Masked' }).fill('masked-secret');
        await page.getByRole('textbox', { name: 'Number' }).fill('number-secret');
      },
      13,
    );
    recorded = out.json as Recorded;
  });

  it('writes the flow', () => {
    expect(out.code).toBe(0);
  });

  it('keeps no keystroke typed into a role="textbox" that isn’t an input, or behind one', () => {
    expect(recorded.steps.slice(0, 4)).toEqual([
      { click: 'Memo' },
      { type: '<not recorded>' },
      { click: 'Secure' },
      { type: '<not recorded>' },
    ]);
    const all = everything(dir, 'flows/vault.flow.yaml', out);
    expect(all).not.toContain('memo-secret');
    expect(all).not.toContain('closed-secret');
  });

  it('takes back a fill whose field is masked when it loses focus', () => {
    expect(recorded.steps.slice(4, 6)).toEqual([{ fill: 'Answer', with: '<password>' }, { click: 'Done' }]);
    expect(everything(dir, 'flows/vault.flow.yaml', out)).not.toContain('blue-answer');
  });

  it('keeps out a field put in place of a password field by its name', () => {
    expect(recorded.steps.slice(6, 8)).toEqual([
      { click: 'Show vault' },
      { fill: 'Vault', role: 'textbox', with: '<password>' },
    ]);
    expect(everything(dir, 'flows/vault.flow.yaml', out)).not.toContain('swap-secret');
  });

  it('keeps out a field whose label, placeholder, title, mask or autocomplete says it holds a secret', () => {
    expect(recorded.steps.slice(8)).toEqual([
      { fill: 'API key', with: '<password>' },
      { fill: 'Card', with: '<password>' },
      { fill: 'Extra', with: '<password>' },
      { fill: 'Masked', with: '<password>' },
      { fill: 'Number', with: '<password>' },
    ]);
    const all = everything(dir, 'flows/vault.flow.yaml', out);
    for (const secret of ['key-secret', 'code-secret', 'verify-secret', 'masked-secret', 'number-secret'])
      expect(all).not.toContain(secret);
  });

  it('keeps a token out of the start path', () => {
    expect(everything(dir, 'flows/vault.flow.yaml', out)).not.toContain(TOKEN);
  });
});

describe('a drive on fields Rehearse can’t call plain', () => {
  let dir: string;
  let log: string;
  let flow: string;

  beforeAll(async () => {
    dir = web(true);
    await cli(dir, 'drive', 'start', '--start', `/vault#${TOKEN}`);
    try {
      await cli(dir, 'drive', 'fill', '--name', 'Answer', '--with', 'blue-answer');
      await cli(dir, 'drive', 'click', '--name', 'Done');
      await cli(dir, 'drive', 'fill', '--name', 'Nick name', '--with', 'retarget-secret');
      await cli(dir, 'drive', 'click', '--name', 'First digit');
      await cli(dir, 'drive', 'type', 'qz');
      await cli(dir, 'drive', 'click', '--name', 'Done');
      await cli(dir, 'drive', 'type', 'on-a-button');
      await cli(dir, 'drive', 'fill', '--name', 'Note', '--with', TOKEN.toUpperCase());
      await cli(dir, 'drive', 'fill', '--name', 'Note', '--with', Buffer.from(TOKEN).toString('base64'));
      await cli(dir, 'drive', 'fill', '--name', 'Note', '--with', `x ${TOKEN.slice(4)} y`);
    } finally {
      await cli(dir, 'drive', 'stop');
    }
    log = readFileSync(path.join(dir, '.rehearse', 'drive-steps.jsonl'), 'utf8');
    await cli(dir, 'record', 'flows/vault.flow.yaml', '--from-drive');
    flow = readFileSync(path.join(dir, 'flows/vault.flow.yaml'), 'utf8');
  });

  it('takes back a fill whose field is masked when it loses focus', () => {
    expect(log).not.toContain('blue-answer');
  });

  it('keeps no text Playwright filled into another element than the one named', () => {
    expect(log).not.toContain('retarget-secret');
  });

  it('keeps no text when focus moved while typing, or wasn’t on a plain field', () => {
    expect(log).not.toContain('qz');
    expect(log).not.toContain('on-a-button');
  });

  it('keeps a token out, however it was written, and out of the start path', () => {
    for (const text of [log, flow]) {
      expect(text.toLowerCase()).not.toContain(TOKEN);
      expect(text).not.toContain(Buffer.from(TOKEN).toString('base64').slice(0, 20));
      expect(text).not.toContain(TOKEN.slice(4));
    }
  });
});

describe('a token in what was typed', () => {
  const kept = (text: string) =>
    (drive as unknown as Record<string, (...a: unknown[]) => unknown>).keptText!(
      text,
      { owner: 'tok/en+value=1abc' },
      'owner',
      true,
    );

  it('is kept out when it is written in another case, URL-encoded, in base64, or in part', () => {
    expect(kept('TOK/EN+VALUE=1ABC')).toBeNull();
    expect(kept(`?t=${encodeURIComponent('tok/en+value=1abc')}`)).toBeNull();
    expect(kept(`Basic ${Buffer.from('user:tok/en+value=1abc').toString('base64')}`)).toBeNull();
    expect(kept('x en+value=1abc y')).toBeNull();
    expect(kept('as tok/en+value=1abc')).toEqual({ text: 'as {{token}}', fillsIn: true });
    expect(kept('plain words')).toEqual({ text: 'plain words', fillsIn: false });
  });
});

describe('what a person does, taken as steps, allowing only plain fields', () => {
  const Taking = (record as unknown as { Taking: typeof record.Taking }).Taking;
  const text = (field: string, name: string, value: string, more: Partial<Seen> = {}): Seen =>
    ({
      kind: 'text',
      field,
      role: 'textbox',
      name,
      identities: [`name:${name.toLowerCase()}`],
      plain: true,
      secret: false,
      value,
      ...more,
    }) as Seen;

  it('never quotes typed text in a warning, and counts it instead', async () => {
    const taking = new Taking(async () => 'one');
    await taking.take(text('d:1', '', 'hello there'));
    expect(taking.notes).toEqual([expect.stringMatching(/^Before the first step, 11 characters were typed/)]);
    expect(taking.notes.join(' ')).not.toContain('hello');
  });

  it('turns characters typed outside a plain field into a placeholder', async () => {
    const taking = new Taking(async () => 'one');
    for (const key of ['g', 'g'])
      await taking.take({
        kind: 'key',
        key,
        code: `Key${key.toUpperCase()}`,
        control: false,
        alt: false,
        shift: false,
        meta: false,
        inField: false,
        multiline: false,
        choosing: false,
      });
    expect(taking.taken.map((t) => t.step)).toEqual([{ type: '<not recorded>' }]);
  });
});
