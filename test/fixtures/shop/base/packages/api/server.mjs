import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

const port = Number(process.argv[process.argv.indexOf('--port') + 1]);
const people = { 'local-owner-0001': 'owner', 'local-member-0002': 'member' };
const items = [];

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};
const whoOf = (req) => people[(req.headers.authorization ?? '').replace(/^Bearer /, '')] ?? null;
const shown = (item) => ({ id: item.id, name: item.name, price: item.price, createdAt: item.createdAt });

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const who = whoOf(req);
  if (url.pathname === '/health') return send(res, 200, { ok: true });
  if (url.pathname === '/about')
    return send(res, 200, { name: 'Shop', payments: process.env.PAYMENTS ?? 'none' });
  if (url.pathname === '/ping') return send(res, 200, { pong: true });
  if (!who) return send(res, 401, { error: { code: 'unauthorized', correlationId: randomUUID() } });
  if (url.pathname === '/admin')
    return who === 'owner'
      ? send(res, 200, { orders: 0 })
      : send(res, 404, { error: { code: 'not_found', correlationId: randomUUID() } });
  if (url.pathname === '/items/count') return send(res, 200, { count: items.length });
  if (url.pathname === '/items' && req.method === 'POST') {
    if (who !== 'owner') return send(res, 403, { error: { code: 'forbidden' } });
    let body = '';
    for await (const chunk of req) body += chunk;
    const item = { id: randomUUID(), createdAt: new Date().toISOString(), ...JSON.parse(body) };
    items.push(item);
    return send(res, 201, shown(item));
  }
  if (url.pathname === '/items') return send(res, 200, { items: items.map(shown), next: null });
  return send(res, 404, { error: { code: 'not_found' } });
}).listen(port, '127.0.0.1');
