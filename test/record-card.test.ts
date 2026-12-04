import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { asThePerson, cli, web } from './helpers.ts';

type Recorded = {
  steps: Record<string, string | boolean>[];
  warnings: { line: number | null; step: number | null; says: string }[];
};

type Said = Awaited<ReturnType<typeof cli>>;

const everything = (dir: string, file: string, out: Said, heard: readonly string[]) =>
  `${readFileSync(path.join(dir, file), 'utf8')}\n${JSON.stringify(out.json)}\n${out.text}\n${heard.join('\n')}`;

describe('a person who chooses a secret option, and names a button after a password', () => {
  let dir: string;
  let out: Said;
  let recorded: Recorded;
  const heard: string[] = [];

  beforeAll(async () => {
    dir = web(true);
    out = await asThePerson(
      dir,
      ['flows/card.flow.yaml', '--start', '/card', '--json'],
      async (page) => {
        await page.getByRole('combobox', { name: 'Expiry' }).selectOption({ index: 2 });
        await page.getByRole('combobox', { name: 'Month' }).selectOption('Jun-2032');
        await page.getByRole('textbox', { name: 'Month typed' }).fill('typed-0612');
        await page.getByRole('combobox', { name: 'Later' }).selectOption('Bee-2033');
        await page.evaluate(() => document.getElementById('later')!.setAttribute('autocomplete', 'cc-exp'));
        await page.getByRole('textbox', { name: 'Password' }).fill('hunter2xyz');
        await page.getByRole('button', { name: 'Copy hunter2xyz' }).click();
      },
      6,
      heard,
    );
    recorded = out.json as Recorded;
  });

  it('writes the flow', () => {
    expect(out.code).toBe(0);
  });

  it('writes a placeholder for an option chosen in a select with a secret autocomplete', () => {
    expect(recorded.steps.slice(0, 2)).toEqual([
      { fill: 'Expiry', with: '<password>' },
      { fill: 'Month', with: '<password>' },
    ]);
    const all = everything(dir, 'flows/card.flow.yaml', out, heard);
    expect(all).not.toContain('Mar-2031');
    expect(all).not.toContain('Jun-2032');
  });

  it('keeps out text typed into a field whose autocomplete is cc-exp-month', () => {
    expect(recorded.steps[2]).toEqual({ fill: 'Month typed', with: '<password>' });
    expect(everything(dir, 'flows/card.flow.yaml', out, heard)).not.toContain('typed-0612');
  });

  it('takes back an option when its select becomes secret afterwards', () => {
    expect(recorded.steps[3]).toEqual({ fill: 'Later', with: '<password>' });
    expect(everything(dir, 'flows/card.flow.yaml', out, heard)).not.toContain('Bee-2033');
  });

  it('hides a secret value in a step’s name, and says the name needs editing', () => {
    expect(recorded.steps[5]).toEqual({ click: 'Copy ‹secret›', role: 'button' });
    expect(recorded.warnings.find((w) => w.step === 6)?.says).toContain('secret value');
    expect(heard.find((line) => line.includes('Copy ‹secret›'))).toContain('secret value');
    expect(everything(dir, 'flows/card.flow.yaml', out, heard)).not.toContain('hunter2xyz');
  });
});

describe('a drive that fills a secret select with an option it hasn’t', () => {
  it('says which options there are without the one chosen', async () => {
    const dir = web();
    await cli(dir, 'drive', 'start', '--start', '/card');
    try {
      const out = await cli(dir, 'drive', 'fill', '--name', 'Expiry', '--with', 'Dec-2099', '--json');
      expect(out.json).toMatchObject({ ok: false, failure: 'not_found' });
      expect((out.json as { says: string }).says).not.toContain('Jan-2031');
    } finally {
      await cli(dir, 'drive', 'stop');
    }
  });
});
