import type { Manifest } from '../manifest/index.ts';
import type { Running } from '../services/index.ts';

export function baseVars(m: Manifest, checkout: string, running: readonly Running[]): Record<string, string> {
  const vars: Record<string, string> = { checkout, manifest: m.dir };
  for (const r of running) {
    if (r.url) vars[`${r.name}_url`] = r.url;
    if (r.port !== null) vars[`${r.name}_port`] = String(r.port);
  }
  const main = m.defaults.service ? running.find((r) => r.name === m.defaults.service) : undefined;
  if (main?.url) vars.url = main.url;
  return vars;
}
