import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Service } from './types.ts';

export const INBOX = 'inbox';

const here = fileURLToPath(import.meta.url);
const serverFile = path.join(path.dirname(here), '..', 'inbox', `server${path.extname(here)}`);

const quoted = (text: string): string => `'${text.replace(/'/g, `'\\''`)}'`;

export const inboxService = (): Service => ({
  name: INBOX,
  describe: "Rehearse's test inbox: it keeps the mail services send it, and sends none on.",
  up: `${quoted(process.execPath)} ${quoted(serverFile)} {{port}}`,
  cwd: null,
  port: 'auto',
  url: 'smtp://127.0.0.1:{{port}}',
  ready: { log: "Rehearse's inbox is listening" },
  timeoutMs: 15_000,
  down: null,
  env: {},
  isolate: null,
  drive: null,
  attach: null,
  keys: {},
  repository: null,
});
