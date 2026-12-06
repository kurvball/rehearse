import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { asThePerson, cli, web } from './helpers.ts';

type Recorded = {
  steps: Record<string, string | boolean>[];
  warnings: { line: number | null; step: number | null; says: string }[];
};

type Said = Awaited<ReturnType<typeof cli>>;

type Ran = { ok: boolean; observed: { steps: { tree: string | null }[] } };

const LONG = 'Q7'.repeat(70);

describe('a password a person types key by key', () => {
  let dir: string;
  let out: Said;
  let recorded: Recorded;
  const heard: string[] = [];

  beforeAll(async () => {
    dir = web(true);
    out = await asThePerson(
      dir,
      ['flows/keys.flow.yaml', '--start', '/card', '--json'],
      async (page) => {
        await page.getByRole('textbox', { name: 'Password' }).pressSequentially('testpass9');
        await page.getByRole('button', { name: 'Run tests' }).click();
        await page.getByRole('textbox', { name: 'Long key' }).fill(LONG);
        await page.getByRole('button', { name: `Send ${LONG}` }).click();
      },
      4,
      heard,
    );
    recorded = out.json as Recorded;
  });

  it('leaves a name that holds a piece of it as it is', () => {
    expect(out.code).toBe(0);
    expect(recorded.steps.slice(0, 2)).toEqual([
      { fill: 'Password', with: '<password>' },
      { click: 'Run tests' },
    ]);
    expect(recorded.warnings.some((w) => w.step === 2)).toBe(false);
    expect(heard.some((line) => line.includes('click “Run tests”'))).toBe(true);
  });

  it('hides it whole, even in a name longer than a flow takes', () => {
    const all = `${readFileSync(path.join(dir, 'flows/keys.flow.yaml'), 'utf8')}\n${JSON.stringify(out.json)}\n${out.text}\n${heard.join('\n')}`;
    expect(all).not.toContain('testpass9');
    expect(all).not.toContain(LONG.slice(0, 20));
    expect(recorded.steps[3]).toEqual({ click: 'Send ‹secret›', role: 'button' });
  });
});

describe('a password typed key by key before the page navigates', () => {
  let dir: string;
  let out: Said;
  let recorded: Recorded;
  const heard: string[] = [];

  beforeAll(async () => {
    dir = web(true);
    out = await asThePerson(
      dir,
      ['flows/reload.flow.yaml', '--start', '/card', '--json'],
      async (page) => {
        await page.getByRole('textbox', { name: 'Password' }).pressSequentially('hunter2xyz');
        await page.getByRole('textbox', { name: 'Password' }).press('Enter');
        await page.reload();
        await page.getByRole('textbox', { name: 'Long key' }).pressSequentially('testpass9');
        await page.getByRole('textbox', { name: 'Long key' }).press('Enter');
        await page.reload();
        await page.getByRole('button', { name: 'Run tests' }).click();
        await page.getByRole('button', { name: 'Copy hunter2xyz' }).click();
      },
      6,
      heard,
    );
    recorded = out.json as Recorded;
  });

  it('still hides it in a name on the next page', () => {
    expect(out.code).toBe(0);
    expect(recorded.steps[5]).toEqual({ click: 'Copy ‹secret›', role: 'button' });
    expect(recorded.warnings.find((w) => w.step === 6)?.says).toContain('secret value');
    const all = `${readFileSync(path.join(dir, 'flows/reload.flow.yaml'), 'utf8')}\n${JSON.stringify(out.json)}\n${out.text}\n${heard.join('\n')}`;
    expect(all).not.toContain('hunter2xyz');
    expect(all).not.toContain('testpass9');
  });

  it('leaves a name that holds only a piece of one as it is', () => {
    expect(recorded.steps[4]).toEqual({ click: 'Run tests' });
    expect(recorded.warnings.some((w) => w.step === 5)).toBe(false);
  });
});

describe('a password typed key by key into a page that submits it on its last key', () => {
  it('stays hidden whole in the name of the next field typed into', async () => {
    const dir = web();
    const heard: string[] = [];
    const out = await asThePerson(
      dir,
      ['flows/note.flow.yaml', '--start', '/auto', '--json'],
      async (page) => {
        await page.getByRole('textbox', { name: 'Password' }).pressSequentially('hunter2xyz');
        await page.waitForURL('**/card');
        await page.getByRole('textbox', { name: 'Note for hunter2xyz' }).pressSequentially('a plain note');
      },
      2,
      heard,
    );
    const recorded = out.json as Recorded;
    expect(recorded.steps[1]).toMatchObject({ fill: 'Note for ‹secret›', with: 'a plain note' });
    expect(recorded.warnings.find((w) => w.step === 2)?.says).toContain('secret value');
    const all = `${readFileSync(path.join(dir, 'flows/note.flow.yaml'), 'utf8')}\n${JSON.stringify(out.json)}\n${out.text}\n${heard.join('\n')}`;
    expect(all).not.toContain('hunter2xyz');
  });
});

describe('a secret the page rewrites as it is typed', () => {
  it('is hidden in the form the page shows, not only in the keys typed', async () => {
    const dir = web();
    const heard: string[] = [];
    const out = await asThePerson(
      dir,
      ['flows/token.flow.yaml', '--start', '/card', '--json'],
      async (page) => {
        await page.getByRole('textbox', { name: 'API token' }).pressSequentially('token9xyz');
        await page.getByRole('button', { name: 'Copy TOKEN9XYZ' }).click();
      },
      2,
      heard,
    );
    const recorded = out.json as Recorded;
    expect(recorded.steps[1]).toEqual({ click: 'Copy ‹secret›', role: 'button' });
    const all = `${readFileSync(path.join(dir, 'flows/token.flow.yaml'), 'utf8')}\n${JSON.stringify(out.json)}\n${out.text}\n${heard.join('\n')}`;
    expect(all).not.toContain('TOKEN9XYZ');
  });
});

describe('a password typed key by key and edited with Backspace', () => {
  it('leaves a name that holds a piece of it as it is, and hides it whole', async () => {
    const dir = web();
    const heard: string[] = [];
    const out = await asThePerson(
      dir,
      ['flows/edited.flow.yaml', '--start', '/card', '--json'],
      async (page) => {
        const field = page.getByRole('textbox', { name: 'Password' });
        await field.pressSequentially('testpass8');
        for (let i = 0; i < 6; i += 1) await field.press('Backspace');
        await field.pressSequentially('word1');
        await page.getByRole('button', { name: 'Run tests' }).click();
      },
      2,
      heard,
    );
    const recorded = out.json as Recorded;
    expect(recorded.steps).toEqual([{ fill: 'Password', with: '<password>' }, { click: 'Run tests' }]);
    expect(recorded.warnings.some((w) => w.step === 2)).toBe(false);
    const all = `${readFileSync(path.join(dir, 'flows/edited.flow.yaml'), 'utf8')}\n${JSON.stringify(out.json)}\n${out.text}\n${heard.join('\n')}`;
    expect(all).not.toContain('tesword1');
  });
});

describe('a password a flow types key by key', () => {
  it('leaves a name that holds a piece of it as it is in the trees, and hides it whole', async () => {
    const dir = web();
    writeFileSync(
      path.join(dir, 'flows/keys.flow.yaml'),
      'name: Run the tests after a password\nservice: web\nstart: /card\nsteps:\n  - click: Password\n    role: textbox\n  - type: testpass9\n  - snapshot: Run tests\n',
    );
    const ran = (await cli(dir, 'run', 'flows/keys.flow.yaml', '--json')).json as Ran;
    expect(ran.ok).toBe(true);
    const trees = ran.observed.steps.map((s) => s.tree ?? '').join('\n');
    expect(ran.observed.steps.at(-1)!.tree).toBe('- button "Run tests"');
    expect(trees).not.toContain('testpass9');
    expect(trees).not.toContain('‹secret›s');
  });
});
