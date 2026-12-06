import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { readMail } from './mail.ts';
import { mailDir, type Envelope } from './smtp.ts';

export interface Message extends Envelope {
  subject: string | null;
  text: string | null;
  html: boolean;
  links: string[];
}

export function messageIn(dir: string, id: string): Message | null {
  const envelope = path.join(dir, `${id}.json`);
  const raw = path.join(dir, `${id}.eml`);
  if (!existsSync(envelope) || !existsSync(raw)) return null;
  let kept: Envelope;
  try {
    kept = JSON.parse(readFileSync(envelope, 'utf8')) as Envelope;
  } catch {
    return null;
  }
  const read = readMail(readFileSync(raw));
  return {
    id: kept.id,
    at: kept.at,
    from: read.from ?? kept.from,
    to: kept.to,
    subject: read.subject,
    text: read.text,
    html: read.html,
    links: read.links,
  };
}

export function messagesIn(scratch: string, to: string | null = null): Message[] {
  const dir = mailDir(scratch);
  if (!existsSync(dir)) return [];
  const wanted = to?.toLowerCase() ?? null;
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => messageIn(dir, f.slice(0, -'.json'.length)))
    .filter((m): m is Message => m !== null)
    .filter((m) => wanted === null || m.to.some((address) => address.toLowerCase() === wanted));
}
