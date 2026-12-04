import { statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  driveArgv,
  parseDrive,
  stepOf,
  stepWords,
  findNamed,
  namedIn,
  writeDriving,
} from '../src/drive/index.ts';
import { scratch } from './helpers.ts';

describe('the drive grammar, as a service’s own driver reads it', () => {
  it.each([
    [
      ['click', '--name', 'Save', '--role', 'button', '--json'],
      { command: 'click', name: 'Save', role: 'button' },
    ],
    [['type', 'hello'], { command: 'type', text: 'hello' }],
    [['key', 'ControlOrMeta+j'], { command: 'key', key: 'ControlOrMeta+j' }],
    [['snapshot'], { command: 'snapshot', name: null, role: null }],
    [
      ['fill', '--name', 'Email', '--with', 'a@b.test'],
      { command: 'fill', name: 'Email', role: null, text: 'a@b.test' },
    ],
    [['screenshot', 'shot.png'], { command: 'screenshot', file: 'shot.png' }],
    [['stop'], { command: 'stop' }],
  ])('reads %j', (argv, command) => {
    const parsed = parseDrive(argv);
    expect(parsed).toMatchObject({ ok: true, command });
    if (
      parsed.ok &&
      parsed.command.command !== 'start' &&
      parsed.command.command !== 'stop' &&
      parsed.command.command !== 'fill'
    )
      expect(parseDrive(driveArgv(parsed.command))).toMatchObject({ ok: true, command });
  });

  it.each([
    [[], 'Name a drive command'],
    [['hover'], 'Drive has no hover command'],
    [['click'], 'Give `click` the element’s accessible name'],
    [['click', '--name', 'x', '--role', 'potato'], 'Drive knows no potato role'],
    [['snapshot', '--role', 'button'], '`--role` narrows `--name`'],
    [['key', 'Hyper+q'], "Drive can't press Hyper+q"],
    [['screenshot', 'shot.jpg'], 'saves a .png file'],
    [['stop', 'now'], 'takes nothing more'],
  ])('refuses %j in words', (argv, says) => {
    const parsed = parseDrive(argv);
    expect(parsed.ok).toBe(false);
    expect(parsed.ok ? '' : parsed.says).toContain(says);
  });

  it('checks a written step: one verb, a known role and key', () => {
    expect(stepOf({ click: 'Save', role: 'button' }, 1)).toEqual({ click: 'Save', role: 'button' });
    expect(() => stepOf({ click: 'Save', key: 'Enter' }, 2)).toThrow("Step 2 isn't a step");
    expect(() => stepOf({ key: 'Hyper+q' }, 3)).toThrow('Step 3 presses a key');
    expect(() => stepOf({ click: 'x', with: 'y' }, 4)).toThrow('Step 4 has more than its click');
  });

  it('takes literal on a fill step only, as true or false', () => {
    const step = { fill: 'Search', with: 'Hi {{token}}', literal: true };
    expect(stepOf(step, 1)).toEqual(step);
    expect(() => stepOf({ click: 'x', literal: true }, 2)).toThrow("Step 2's literal");
    expect(() => stepOf({ fill: 'x', literal: 'yes' }, 3)).toThrow("Step 3's literal");
  });
});

describe('finding the one element a step names', () => {
  const tree = `- main:\n  - heading "Shop" [level=1]\n  - button "Add to basket"\n  - navigation "Pages":\n    - link "Settings"\n  - button "Settings"`;
  it('finds by name and role, and says what is near or alike', () => {
    expect(findNamed(namedIn(tree), 'Add to basket', null)).toMatchObject({
      found: 'one',
      one: { role: 'button' },
    });
    expect(findNamed(namedIn(tree), 'Settings', null)).toMatchObject({ found: 'many' });
    expect(findNamed(namedIn(tree), 'Settings', 'link')).toMatchObject({
      found: 'one',
      one: { within: 'navigation “Pages”' },
    });
    const near = findNamed(namedIn(tree), 'Add to baskt', null);
    expect(near.found === 'none' && near.near.map((n) => n.name)).toEqual(['Add to basket']);
  });
});

describe('a step, in words', () => {
  it('reads the way a person would say it: click “Save” (button)', () => {
    expect(stepWords({ click: 'Save', role: 'button' })).toBe('click “Save” (button)');
    expect(stepWords({ fill: 'Email', with: 'a@b.test' })).toBe('fill “Email” with “a@b.test”');
    expect(stepWords({ key: 'Enter' })).toBe('press Enter');
  });
});

describe('what drive start keeps for the next command', () => {
  it('is readable only by this user, since it holds the daemon’s secret', () => {
    const dir = scratch();
    writeDriving(dir, {
      driver: 'browser',
      service: null,
      checkout: dir,
      port: 1,
      pid: process.pid,
      secret: 'not for a web page',
      since: '2026-01-15T12:00:00.000Z',
    });
    expect(statSync(path.join(dir, '.rehearse', 'drive.json')).mode & 0o777).toBe(0o600);
  });
});
