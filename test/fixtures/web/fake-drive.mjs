import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const dir = process.env.FAKE_DRIVE_DIR ?? process.cwd();
const stateFile = path.join(dir, 'fake-drive.json');
const [verb, ...rest] = process.argv.slice(2).filter((a) => a !== '--json');
const flag = (name) => (rest.includes(`--${name}`) ? rest[rest.indexOf(`--${name}`) + 1] : null);
const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : null;
const tree = (s) =>
  `- heading "Settings" [level=1]\n- switch "Ask before closing" [checked=${s.asking}]\n- status: ${s.world}`;
const say = (r) => process.stdout.write(`${JSON.stringify({ ms: 1, file: null, tree: null, ...r })}\n`);

if (verb === 'start') {
  writeFileSync(stateFile, JSON.stringify({ asking: false, world: flag('scenario') ?? 'none' }));
  setTimeout(() => process.exit(0), Number(flag('linger') ?? 0));
} else if (!state) {
  say({ ok: false, command: verb, failure: 'not_running', says: 'The app isn’t running.' });
  process.exit(1);
} else if (verb === 'stop') {
  rmSync(stateFile, { force: true });
  say({ ok: true, command: 'stop' });
} else if (verb === 'snapshot') say({ ok: true, command: 'snapshot', tree: tree(state) });
else if (verb === 'click') {
  if (flag('name') !== 'Ask before closing') {
    say({
      ok: false,
      command: 'click',
      failure: 'not_found',
      says: `Nothing on screen is named “${flag('name')}”.`,
    });
    process.exit(1);
  }
  state.asking = !state.asking;
  writeFileSync(stateFile, JSON.stringify(state));
  say({ ok: true, command: 'click' });
} else say({ ok: true, command: verb });
