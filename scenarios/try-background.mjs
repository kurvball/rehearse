import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { chromium } from 'playwright-core';

const [fixture, into] = process.argv.slice(2);
const repo = path.resolve(into);
const cli = path.resolve('src/cli.ts');
const sameEveryRun = '2026-01-01T00:00:00Z';
const freePort = () =>
  new Promise((resolve) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
const ports = { base: await freePort(), head: await freePort() };
const env = {
  ...process.env,
  GIT_AUTHOR_NAME: 'Rehearse',
  GIT_AUTHOR_EMAIL: 'rehearse@example.com',
  GIT_COMMITTER_NAME: 'Rehearse',
  GIT_COMMITTER_EMAIL: 'rehearse@example.com',
  GIT_AUTHOR_DATE: sameEveryRun,
  GIT_COMMITTER_DATE: sameEveryRun,
  REHEARSE_TRY_CDP_PORTS: `${ports.base},${ports.head}`,
};
const git = (...args) =>
  execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd: repo, env, stdio: 'ignore' });
const edit = (file, change) =>
  writeFileSync(path.join(repo, file), change(readFileSync(path.join(repo, file), 'utf8')));

cpSync(fixture, repo, { recursive: true });
writeFileSync(path.join(repo, '.gitignore'), '.rehearse/\n');
git('init', '-q', '-b', 'main');
git('add', '-A');
git('commit', '-qm', 'The shop');
git('checkout', '-qb', 'change');
edit('server.mjs', (text) => text.replace("?? 'Add to basket'", "?? 'Add to cart'"));
git('commit', '-qam', 'Add to cart');

const step = (...args) => {
  const ran = spawnSync(process.execPath, [cli, 'try', ...args, '--json'], {
    cwd: repo,
    env,
    encoding: 'utf8',
  });
  return { exit: ran.status, json: JSON.parse(ran.stdout.trim().split('\n').at(-1)) };
};
const seen = [];
const until = (found) => {
  for (let asked = 0; asked < 30 && !seen.some(found); asked++)
    seen.push(...step('events', '--since', String(seen.length), '--wait', '2').json.events);
  if (!seen.some(found)) throw new Error(`An event never came: ${JSON.stringify(seen)}`);
};

const started = step('start', 'flows/basket.flow.yaml');
seen.push(...started.json.events);
const answers = { started };
let browser;
try {
  answers.startedAgain = step('start');
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${ports.head}`);
  const page = browser
    .contexts()
    .flatMap((c) => c.pages())
    .find((p) => p.url().startsWith('http'));
  await page.getByRole('searchbox', { name: 'Search' }).fill('pens');
  await page.getByRole('button', { name: 'Add to cart' }).click();
  until((e) => e.type === 'off');
  answers.pointing = step('point', 'head');
  await page.getByRole('heading', { name: 'Shop' }).click();
  until((e) => e.type === 'pointed');
} finally {
  answers.stopped = step('stop');
  await browser?.close();
}
answers.everything = step('events');
answers.pointingAfterTheEnd = step('point', 'head');

const shape = ({ exit, json }) =>
  json.error
    ? { exit, json }
    : {
        exit,
        first: json.events[0]?.type ?? null,
        ended: json.ended,
      };
const kept = {
  started: shape(answers.started),
  startedAgain: answers.startedAgain,
  pointing: shape(answers.pointing),
  stopped: { ...shape(answers.stopped), last: answers.stopped.json.events.at(-1)?.type ?? null },
  everything: answers.everything,
  pointingAfterTheEnd: answers.pointingAfterTheEnd,
};
const base = started.json.events[0].base.checkout;
const numbered = new Map();
const portless = JSON.stringify(kept)
  .replaceAll(base, '{{base}}')
  .replaceAll(repo, '{{head}}')
  .replace(/127\.0\.0\.1:(\d+)/g, (_, port) => {
    if (!numbered.has(port)) numbered.set(port, `{{port ${numbered.size + 1}}}`);
    return `127.0.0.1:${numbered.get(port)}`;
  })
  .replace(/since 20\d\d-[0-9T:.-]+Z/g, 'since {{time}}');
process.stdout.write(`${JSON.stringify(JSON.parse(portless), null, 2)}\n`);
