import { connect } from 'node:net';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { listen, mailDir, messagesIn, readMail, textOfHtml } from '../src/inbox/index.ts';
import { manifestFrom } from '../src/manifest/index.ts';
import { freePort } from '../src/services/index.ts';
import { cli, meets, scratch } from './helpers.ts';

const SENDER = `function send(port, lines) {
  return new Promise((resolve, reject) => {
    const socket = require('node:net').connect(port, '127.0.0.1');
    const said = [];
    let buffer = '';
    let next = 0;
    socket.setEncoding('utf8');
    socket.on('error', reject);
    socket.on('data', (chunk) => {
      buffer += chunk;
      let end;
      while ((end = buffer.indexOf('\\r\\n')) !== -1) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        said.push(line);
        if (/^\\d{3} /.test(line)) {
          if (next < lines.length) socket.write(lines[next++] + '\\r\\n');
          else socket.end();
        }
      }
    });
    socket.on('close', () => resolve(said));
  });
}`;

const send = new Function('require', `${SENDER}; return send;`)((name: string) =>
  name === 'node:net' ? { connect } : null,
) as (port: number, lines: string[]) => Promise<string[]>;

const A_MESSAGE = [
  'EHLO shop',
  'AUTH PLAIN AHNob3AAc2VjcmV0',
  'MAIL FROM:<orders@shop.example>',
  'RCPT TO:<Ada@Example.com>',
  'DATA',
  [
    'From: =?utf-8?Q?Caf=C3=A9_Shop?= <orders@shop.example>',
    'To: ada@example.com',
    'Subject: =?utf-8?B?WW91ciBzaWduLWluIGxpbmsg4pyT?=',
    'MIME-Version: 1.0',
    'Content-Type: multipart/alternative; boundary="b1"',
    '',
    '--b1',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    'Sign in, caf=C3=A9 lover:',
    'http://127.0.0.1:5173/sign-in?code=3D4821',
    '..and nothing else.',
    '--b1',
    'Content-Type: text/html; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(
      '<p>Sign in: <a href="http://127.0.0.1:5173/sign-in?code=4821&amp;to=ada">here</a></p>',
    ).toString('base64'),
    '--b1--',
    '.',
  ].join('\r\n'),
  'QUIT',
];

const left: string[] = [];
afterEach(async () => {
  for (const dir of left.splice(0)) await cli(dir, 'down', '--all');
});

describe("Rehearse's test inbox", () => {
  it('keeps what it is sent, and reads it as a person would', async () => {
    const dir = scratch();
    const port = await freePort();
    const server = await listen(port, mailDir(dir));
    try {
      const said = await send(port, A_MESSAGE);
      expect(said[0]).toMatch(/^220 /);
      expect(said).toContain('235 Signed in');
      expect(said).toContain('250 Kept as 000001');
    } finally {
      server.close();
    }
    const [message, ...more] = messagesIn(dir);
    expect(more).toEqual([]);
    expect(message).toMatchObject({
      id: '000001',
      from: 'Café Shop <orders@shop.example>',
      to: ['Ada@Example.com'],
      subject: 'Your sign-in link ✓',
      text: 'Sign in, café lover:\nhttp://127.0.0.1:5173/sign-in?code=4821\n.and nothing else.',
      html: true,
      links: ['http://127.0.0.1:5173/sign-in?code=4821&to=ada', 'http://127.0.0.1:5173/sign-in?code=4821'],
    });
    expect(messagesIn(dir, 'ada@example.com')).toHaveLength(1);
    expect(messagesIn(dir, 'someone@example.com')).toEqual([]);
  });

  it('takes a sign-in with its first answer, and an address written without brackets', async () => {
    const dir = scratch();
    const port = await freePort();
    const server = await listen(port, mailDir(dir));
    try {
      const said = await send(port, [
        'EHLO shop',
        'AUTH LOGIN c2hvcA==',
        'c2VjcmV0',
        'MAIL FROM: orders@shop.example',
        'RCPT TO: ada@example.com',
        'DATA',
        'Subject: Hi\r\n\r\nHello\r\n.',
        'QUIT',
      ]);
      expect(said).toContain('334 UGFzc3dvcmQ6');
      expect(said).toContain('235 Signed in');
      expect(said).toContain('250 Kept as 000001');
    } finally {
      server.close();
    }
    expect(messagesIn(dir)).toMatchObject([{ from: 'orders@shop.example', to: ['ada@example.com'] }]);
  });

  it('reads links as a person would click them, and leaves attachments out of the text', () => {
    const read = readMail(
      Buffer.from(
        [
          'Subject: =?utf-8?B?4pw=?= =?utf-8?B?kw==?= Ready',
          'Content-Type: multipart/mixed; boundary=outer',
          '',
          '--outer',
          'Content-Type: text/html',
          '',
          '<a href=https://shop.example/a>a</a> or https://shop.example/b.',
          '--outer',
          'Content-Type: text/plain',
          'Content-Disposition: attachment; filename=notes.txt',
          '',
          'attached notes',
          '--outer--',
          '',
        ].join('\r\n'),
      ),
    );
    expect(read).toMatchObject({
      subject: '✓ Ready',
      text: 'a or https://shop.example/b.',
      links: ['https://shop.example/a', 'https://shop.example/b'],
    });
    expect(
      readMail(
        Buffer.from(
          "Subject: x\r\n\r\nGo to https://shop.example/verify?t=1. See https://wiki.example/x_(y) (https://shop.example/z), and https://shop.example/it's!\r\n",
        ),
      ).links,
    ).toEqual([
      'https://shop.example/verify?t=1',
      'https://wiki.example/x_(y)',
      'https://shop.example/z',
      "https://shop.example/it's",
    ]);
  });

  it('reads HTML as text by walking its tags, so no markup is left to run', () => {
    expect(textOfHtml('<scr<script>x</script>ipt>alert(1)</script>after')).toBe('xipt>alert(1)after');
    expect(textOfHtml('<head><title>T</title></head><SCRIPT type=x>bad()</SCRIPT >ok<br/>line')).toBe(
      'ok\nline',
    );
    expect(textOfHtml('<style><!-- p{} </style><script>var a="<!--";</script><p>Hello</p>')).toBe('Hello');
    expect(textOfHtml('<!-- a > b --><p>Hi</p>3 < 4, and &lt;b&gt; is text')).toBe(
      'Hi\n3 < 4, and <b> is text',
    );
    expect(
      textOfHtml('<div>Hello<div>World</div></div><table><tr><td>Name</td><td>Robin</td></tr></table>'),
    ).toBe('Hello\nWorld\n\nName Robin');
    expect(textOfHtml('<a title="a>b">It&rsquo;s 5&mdash;6</a> &constructor; &#xD800;')).toBe(
      'It’s 5—6 &constructor; &#xD800;',
    );
    expect(textOfHtml('if 1 <a and nothing closes it')).toBe('if 1 <a and nothing closes it');
    expect(textOfHtml(`${' '.repeat(5_000_000)}x`)).toBe('x');
  });

  it('reads the text of a message that has only HTML', () => {
    const read = readMail(
      Buffer.from(
        'Subject: Hello\r\nContent-Type: text/html\r\n\r\n<style>p{}</style><p>One &amp; two</p><p>Three<br>four</p>',
      ),
    );
    expect(read).toEqual({
      from: null,
      subject: 'Hello',
      text: 'One & two\n\nThree\nfour',
      html: true,
      links: [],
    });
  });

  it('comes up before a service that names it, and says what it kept', async () => {
    const dir = scratch({
      'rehearse.yaml': `inbox: {}
services:
  shop:
    up: node shop.cjs {{port}}
    port: auto
    env: { SMTP_URL: '{{inbox_url}}' }
`,
      'shop.cjs': `${SENDER}
require('node:http')
  .createServer(async (req, res) => {
    await send(Number(new URL(process.env.SMTP_URL).port), [
      'HELO shop', 'MAIL FROM:<orders@shop.example>', 'RCPT TO:<ada@example.com>', 'DATA',
      'Subject: Thanks\\r\\n\\r\\nSee http://127.0.0.1/orders/1\\r\\n.', 'QUIT',
    ]);
    res.end('sent');
  })
  .listen(Number(process.argv[2]), '127.0.0.1');
`,
    });
    left.push(dir);
    const up = await cli(dir, 'up', 'shop', '--json');
    expect(up.code, up.text).toBe(0);
    const services = (up.json as { services: { name: string; url: string }[] }).services;
    expect(services.map((s) => s.name)).toEqual(['inbox', 'shop']);
    expect(services[0]?.url).toMatch(/^smtp:\/\/127\.0\.0\.1:\d+$/);
    expect(await (await fetch(services[1]!.url)).text()).toBe('sent');
    const kept = await cli(dir, 'inbox', '--json');
    expect(kept.code, kept.text).toBe(0);
    meets('inbox', kept.json);
    expect(kept.json).toMatchObject({
      url: services[0]?.url,
      messages: [{ to: ['ada@example.com'], subject: 'Thanks', links: ['http://127.0.0.1/orders/1'] }],
    });
    expect((await cli(dir, 'inbox')).text).toContain('Thanks');
    await cli(dir, 'down', '--all');
    const after = await cli(dir, 'inbox', '--json');
    expect(after.json).toMatchObject({ url: null, messages: [] });
  });

  it('is refused as a name for a service of your own, and asked for only when the manifest has it', async () => {
    expect(() =>
      manifestFrom(
        'inbox: {}\nservices:\n  inbox: { up: node mail.cjs }\n',
        path.join(scratch(), 'rehearse.yaml'),
      ),
    ).toThrow(/rehearse.yaml:3: Rehearse's own inbox is the service “inbox”/);
    const dir = scratch({ 'rehearse.yaml': 'services:\n  shop: { up: node shop.cjs }\n' });
    const none = await cli(dir, 'inbox', '--json');
    expect(none.code).toBe(1);
    expect(none.text).toContain('The manifest has no inbox');
  });
});
