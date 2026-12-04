import type { IncomingMessage } from 'node:http';

export const STAGE_HOST = '127.0.0.1';

const ownHostsAt = (port: number): string[] => [`${STAGE_HOST}:${port}`, `localhost:${port}`];

export function refusalOf(req: IncomingMessage, port: number): [number, string] | null {
  const ownHosts = ownHostsAt(port);
  if (!ownHosts.includes(req.headers.host ?? '')) return [403, 'The stage answers only at its own address.'];
  const origin = req.headers.origin;
  if (origin !== undefined && !ownHosts.some((h) => origin === `http://${h}`))
    return [403, 'The stage answers only its own page.'];
  if (
    req.method !== 'GET' &&
    req.method !== 'HEAD' &&
    !/^application\/json\b/i.test(req.headers['content-type'] ?? '')
  )
    return [415, 'The stage takes JSON: send content-type application/json.'];
  const site = req.headers['sec-fetch-site'];
  const asksTheApiOrFiles = /^\/(api\/|files)/.test(req.url ?? '/');
  const followsALinkToThePage = !asksTheApiOrFiles && req.method === 'GET';
  if (site && site !== 'same-origin' && !followsALinkToThePage)
    return [403, 'The stage answers only its own page.'];
  return null;
}
