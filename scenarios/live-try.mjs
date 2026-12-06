import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import path from 'node:path';
import { openLiveTry } from '../src/live/index.ts';
import { loadManifest } from '../src/manifest/index.ts';
import { runningServices } from '../src/services/index.ts';

const [fixture, into] = process.argv.slice(2);
const repo = path.resolve(into);
const sameEveryRun = '2026-01-01T00:00:00Z';
const env = {
  ...process.env,
  GIT_AUTHOR_NAME: 'Rehearse',
  GIT_AUTHOR_EMAIL: 'rehearse@example.com',
  GIT_COMMITTER_NAME: 'Rehearse',
  GIT_COMMITTER_EMAIL: 'rehearse@example.com',
  GIT_AUTHOR_DATE: sameEveryRun,
  GIT_COMMITTER_DATE: sameEveryRun,
};
const git = (...args) =>
  execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd: repo, env, stdio: 'ignore' });
const edit = (file, change) =>
  writeFileSync(path.join(repo, file), change(readFileSync(path.join(repo, file), 'utf8')));

cpSync(fixture, repo, { recursive: true });
edit('rehearse.yaml', (text) =>
  `inbox: {}\n${text}`.replace(
    'ready: http://127.0.0.1:{{port}}/\n',
    "ready: http://127.0.0.1:{{port}}/\n    env: { SMTP_URL: '{{inbox_url}}' }\n",
  ),
);
writeFileSync(path.join(repo, '.gitignore'), '.rehearse/\n');
git('init', '-q', '-b', 'main');
git('add', '-A');
git('commit', '-qm', 'The shop');
git('checkout', '-qb', 'change');
edit('server.mjs', (text) => text.replace("?? 'Add to basket'", "?? 'Add to cart'"));
git('commit', '-qam', 'Add to cart');

const mailed = (port, lines) =>
  new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1');
    let buffer = '';
    socket.setEncoding('utf8');
    socket.on('error', reject);
    socket.on('data', (chunk) => {
      buffer += chunk;
      for (let end = buffer.indexOf('\r\n'); end !== -1; end = buffer.indexOf('\r\n')) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (/^\d{3} /.test(line)) {
          const next = lines.shift();
          if (next === undefined) socket.end();
          else socket.write(`${next}\r\n`);
        }
      }
    });
    socket.on('close', resolve);
  });

const events = [];
const { live, pages } = await openLiveTry({
  manifest: loadManifest(path.join(repo, 'rehearse.yaml')),
  scenario: 'flows/basket.flow.yaml',
  headless: true,
  cwd: repo,
});
const reading = (async () => {
  for await (const event of live.events) events.push(event);
})();
const seen = async (found) => {
  for (let waited = 0; waited < 15_000; waited += 50) {
    if (events.some(found)) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`An event never came: ${JSON.stringify(events)}`);
};
try {
  await pages.base.getByRole('searchbox', { name: 'Search' }).fill('pens');
  await pages.base.getByRole('button', { name: 'Add to basket' }).click();
  await pages.base.getByRole('button', { name: 'Add to basket' }).click();
  await seen((e) => e.type === 'step' && e.side === 'base' && e.index === 3);
  await pages.head.getByRole('searchbox', { name: 'Search' }).fill('pens');
  await pages.head.getByRole('button', { name: 'Add to cart' }).click();
  await seen((e) => e.type === 'off');
  await live.point('head');
  await pages.head.getByRole('heading', { name: 'Shop' }).click();
  await seen((e) => e.type === 'pointed');
  const inbox = runningServices(repo).find(
    (r) => r.name === 'inbox' && path.resolve(r.checkout) === path.resolve(repo),
  );
  await mailed(inbox.port, [
    'HELO web',
    'MAIL FROM:<shop@example.com>',
    'RCPT TO:<owner@example.com>',
    'DATA',
    'Subject: Your basket\r\n\r\nSee http://127.0.0.1/basket\r\n.',
    'QUIT',
  ]);
  await seen((e) => e.type === 'mail');
} finally {
  await live.stop();
  await reading;
}

const ports = new Map();
const portless = JSON.stringify(events)
  .replaceAll(live.base.checkout, '{{base}}')
  .replaceAll(repo, '{{head}}')
  .replace(/127\.0\.0\.1:(\d+)/g, (_, port) => {
    if (!ports.has(port)) ports.set(port, `{{port ${ports.size + 1}}}`);
    return `127.0.0.1:${ports.get(port)}`;
  });
process.stdout.write(`${JSON.stringify({ events: JSON.parse(portless) }, null, 2)}\n`);
