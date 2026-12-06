import type { Command } from './command.ts';
import { manifestOf, said } from './command.ts';
import { liveServices } from '../services/index.ts';
import type { Manifest } from '../manifest/index.ts';

export async function servicesOut(m: Manifest) {
  const running = await liveServices(m);
  return {
    v: 1 as const,
    services: Object.values(m.services).map((s) => ({
      name: s.name,
      describe: s.describe,
      up: s.up,
      cwd: s.cwd,
      url: s.url,
      port: s.port,
      ready: s.ready,
      down: s.down,
      isolate: s.isolate,
      drive: s.drive,
      attach: s.attach,
      keys: s.keys,
      repository: s.repository,
      standins: Object.values(m.standins)
        .filter((x) => x.services === null || x.services.includes(s.name))
        .map((x) => x.name),
      running: running
        .filter((r) => r.name === s.name)
        .map((r) => ({
          checkout: r.checkout,
          ...(r.root !== undefined && { root: r.root }),
          url: r.url,
          port: r.port,
          pid: r.pid,
          since: r.since,
        })),
    })),
  };
}

export const services: Command = {
  name: 'services',
  summary: 'What can come up, how Rehearse knows it is ready, and what is up now.',
  usage: 'rehearse services [--json]',
  spec: { valued: [], bare: [] },
  async run(_args, ctx) {
    const m = manifestOf(ctx);
    const out = await servicesOut(m);
    if (out.services.length === 0) return said(out, 'This manifest declares no services.\n');
    const lines = out.services.map((s) => {
      const up = s.running.length
        ? `up: ${s.running.map((r) => `${r.url ?? `pid ${r.pid}`} (${r.checkout})`).join(', ')}`
        : 'not up';
      const extra = [
        s.drive ? `driven by \`${s.drive}\`` : null,
        s.attach ? 'attached to over the DevTools protocol' : null,
        s.standins.length ? `stand-ins: ${s.standins.join(', ')}` : null,
      ]
        .filter(Boolean)
        .join(' · ');
      return `${s.name}${s.describe ? ` — ${s.describe}` : ''}\n  \`${s.up}\`${s.url ? ` at ${s.url}` : ''}\n  ${up}${extra ? `\n  ${extra}` : ''}`;
    });
    return said(out, `${lines.join('\n')}\n`);
  },
};
