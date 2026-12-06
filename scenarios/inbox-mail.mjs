import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const repo = path.resolve(process.argv[2]);
const manifest = path.join(repo, 'rehearse.yaml');
const rehearse = (...args) =>
  execFileSync(process.execPath, ['src/cli.ts', ...args, '--manifest', manifest], { encoding: 'utf8' });

const SHOP = `const lines = [
  'EHLO shop',
  'MAIL FROM:<orders@shop.example>',
  'RCPT TO:<ada@example.com>',
  'DATA',
  'From: Shop <orders@shop.example>\\r\\nTo: ada@example.com\\r\\nSubject: Your sign-in link\\r\\n\\r\\nSign in to the shop:\\r\\nhttp://127.0.0.1:5173/sign-in?code=4821\\r\\n.',
  'QUIT',
];
const socket = require('node:net').connect(Number(new URL(process.env.SMTP_URL).port), '127.0.0.1');
let buffer = '';
socket.setEncoding('utf8');
socket.on('data', (chunk) => {
  buffer += chunk;
  for (let end = buffer.indexOf('\\r\\n'); end !== -1; end = buffer.indexOf('\\r\\n')) {
    const line = buffer.slice(0, end);
    buffer = buffer.slice(end + 2);
    if (/^\\d{3} /.test(line)) lines.length > 0 ? socket.write(lines.shift() + '\\r\\n') : socket.end();
  }
});
socket.on('close', () =>
  require('node:http').createServer((req, res) => res.end('sent')).listen(Number(process.argv[2]), '127.0.0.1'),
);
`;

mkdirSync(repo, { recursive: true });
writeFileSync(
  manifest,
  `inbox: {}
services:
  shop:
    up: node shop.cjs {{port}}
    port: auto
    env: { SMTP_URL: '{{inbox_url}}' }
`,
);
writeFileSync(path.join(repo, 'shop.cjs'), SHOP);
writeFileSync(path.join(repo, '.gitignore'), '.rehearse\n');
execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: repo });

try {
  rehearse('up', 'shop', '--json');
  const kept = JSON.parse(rehearse('inbox', '--json'));
  const port = new URL(kept.url).port;
  const portless = JSON.stringify(kept)
    .replaceAll(repo, '{{checkout}}')
    .replaceAll(`:${port}`, ':{{inbox_port}}');
  process.stdout.write(`${JSON.stringify(JSON.parse(portless), null, 2)}\n`);
} finally {
  rehearse('down');
}
