import { RehearseError } from '../errors.ts';
import { sh, tail } from '../exec.ts';
import { fill, type Manifest, type World } from '../manifest/index.ts';

export function chainOf(m: Manifest, name: string): World[] {
  const chain: World[] = [];
  const seen = new Set<string>();
  for (let at: string | null = name; at !== null; at = m.worlds[at]?.extends ?? null) {
    const w = m.worlds[at];
    if (!w) {
      const known = Object.keys(m.worlds);
      throw new RehearseError(
        'no_world',
        `There is no world “${at}”${known.length ? `: there is ${known.map((k) => `“${k}”`).join(', ')}` : ' in the manifest'}.`,
      );
    }
    if (seen.has(at)) throw new RehearseError('manifest', `The worlds extend in a circle at “${at}”.`);
    seen.add(at);
    chain.unshift(w);
  }
  return chain;
}

export interface WorldsOut {
  v: 1;
  worlds: {
    name: string;
    describe: string | null;
    extends: string | null;
    chain: string[];
    add: string | null;
    default: boolean;
  }[];
}

export function worldsOut(m: Manifest): WorldsOut {
  return {
    v: 1,
    worlds: Object.values(m.worlds).map((w) => ({
      name: w.name,
      describe: w.describe,
      extends: w.extends,
      chain: chainOf(m, w.name).map((x) => x.name),
      add: w.add,
      default: m.defaults.world === w.name,
    })),
  };
}

export async function applyWorld(
  m: Manifest,
  world: string,
  when: 'before' | 'add',
  cwd: string,
  vars: Record<string, string>,
): Promise<void> {
  for (const w of chainOf(m, world)) {
    const command = w[when];
    if (!command) continue;
    const ran = await sh(fill(command, { ...vars, world }), {
      cwd,
      timeoutMs: 5 * 60_000,
      env: vars.url ? { REHEARSE_URL: vars.url } : {},
    });
    if (ran.code !== 0)
      throw new RehearseError(
        'world',
        `The world ${w.name} didn't build (${command}): ${tail(ran.stderr || ran.stdout) || `exit ${ran.code}`}`,
      );
  }
}
