import { mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import path from 'node:path';

const MOST_A_MESSAGE_HOLDS = 25 * 1024 * 1024;
const MOST_A_LINE_HOLDS = 1024 * 1024;

export const mailDir = (scratch: string): string => path.join(scratch, 'mail');

export interface Envelope {
  id: string;
  at: string;
  from: string | null;
  to: string[];
}

const addressIn = (text: string): string | null => {
  const inBrackets = /<([^>]*)>/.exec(text)?.[1];
  const address = (inBrackets ?? text.trim().split(/\s/)[0] ?? '').trim();
  return address === '' ? null : address;
};

function nextIdIn(dir: string): string {
  const taken = readdirSync(dir).filter((f) => f.endsWith('.eml')).length;
  return String(taken + 1).padStart(6, '0');
}

function keep(dir: string, envelope: Omit<Envelope, 'id' | 'at'>, raw: Buffer): Envelope {
  mkdirSync(dir, { recursive: true });
  const kept: Envelope = { id: nextIdIn(dir), at: new Date().toISOString(), ...envelope };
  writeFileSync(path.join(dir, `${kept.id}.eml`), raw);
  const file = path.join(dir, `${kept.id}.json`);
  writeFileSync(`${file}.part`, `${JSON.stringify(kept)}\n`);
  renameSync(`${file}.part`, file);
  return kept;
}

type Waiting = 'command' | 'data' | 'auth-plain' | 'auth-login-user' | 'auth-login-password';

function converse(socket: Socket, dir: string, onMail: (e: Envelope) => void): void {
  let waiting: Waiting = 'command';
  let from: string | null = null;
  let to: string[] = [];
  let pending = Buffer.alloc(0);
  let data: Buffer[] = [];
  let size = 0;
  const say = (line: string) => socket.write(`${line}\r\n`);
  const reset = () => {
    from = null;
    to = [];
    data = [];
    size = 0;
  };
  const command = (line: string) => {
    const verb = line.slice(0, 4).toUpperCase();
    const rest = line.slice(4).trim();
    if (verb === 'EHLO') {
      socket.write('250-rehearse inbox\r\n250-AUTH PLAIN LOGIN\r\n250-SIZE 26214400\r\n250 8BITMIME\r\n');
    } else if (verb === 'HELO') say('250 rehearse inbox');
    else if (verb === 'MAIL') {
      reset();
      from = addressIn(rest.replace(/^FROM:/i, ''));
      say('250 OK');
    } else if (verb === 'RCPT') {
      const address = addressIn(rest.replace(/^TO:/i, ''));
      if (address) to.push(address);
      say('250 OK');
    } else if (verb === 'DATA') {
      if (to.length === 0) say('554 No one to send it to');
      else {
        waiting = 'data';
        say('354 End it with a line holding only a dot');
      }
    } else if (verb === 'AUTH') {
      const [kind, initial] = rest.split(/\s+/);
      if (kind?.toUpperCase() === 'PLAIN') {
        if (initial) say('235 Signed in');
        else {
          waiting = 'auth-plain';
          say('334 ');
        }
      } else if (kind?.toUpperCase() === 'LOGIN') {
        waiting = initial ? 'auth-login-password' : 'auth-login-user';
        say(initial ? '334 UGFzc3dvcmQ6' : '334 VXNlcm5hbWU6');
      } else say('504 Only PLAIN and LOGIN');
    } else if (verb === 'RSET') {
      reset();
      say('250 OK');
    } else if (verb === 'NOOP') say('250 OK');
    else if (verb === 'QUIT') {
      say('221 Bye');
      socket.end();
    } else say('502 Not something this inbox does');
  };
  const line = (text: string) => {
    if (waiting === 'command') return command(text);
    if (waiting === 'auth-plain') {
      waiting = 'command';
      return say('235 Signed in');
    }
    if (waiting === 'auth-login-user') {
      waiting = 'auth-login-password';
      return say('334 UGFzc3dvcmQ6');
    }
    if (waiting === 'auth-login-password') {
      waiting = 'command';
      return say('235 Signed in');
    }
  };
  const dataLine = (raw: Buffer) => {
    const text = raw.toString('latin1');
    if (text === '.\r\n' || text === '.\n') {
      waiting = 'command';
      if (size > MOST_A_MESSAGE_HOLDS) say('552 Larger than this inbox keeps');
      else {
        const kept = keep(dir, { from, to }, Buffer.concat(data));
        onMail(kept);
        say(`250 Kept as ${kept.id}`);
      }
      reset();
      return;
    }
    const unstuffed = text.startsWith('..') ? raw.subarray(1) : raw;
    size += unstuffed.length;
    if (size <= MOST_A_MESSAGE_HOLDS) data.push(unstuffed);
  };
  socket.on('data', (chunk: Buffer) => {
    pending = Buffer.concat([pending, chunk]);
    if (pending.indexOf(10) === -1 && pending.length > MOST_A_LINE_HOLDS) {
      say('500 A line longer than this inbox reads');
      socket.end();
      pending = Buffer.alloc(0);
      return;
    }
    for (let end = pending.indexOf(10); end !== -1; end = pending.indexOf(10)) {
      const raw = pending.subarray(0, end + 1);
      pending = pending.subarray(end + 1);
      if (waiting === 'data') dataLine(raw);
      else line(raw.toString('utf8').replace(/\r?\n$/, ''));
    }
  });
  socket.on('error', () => socket.destroy());
  say('220 rehearse inbox: it keeps what it is sent, and sends nothing on');
}

export function listen(
  port: number,
  dir: string,
  onMail: (e: Envelope) => void = () => undefined,
): Promise<Server> {
  mkdirSync(dir, { recursive: true });
  const server = createServer((socket) => converse(socket, dir, onMail));
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}
