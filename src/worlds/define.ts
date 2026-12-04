export interface WorldContext {
  world: string;
  url: string | null;
  args: Record<string, string>;
  shared: Record<string, unknown>;
}

export interface WorldDefinition<C extends WorldContext = WorldContext> {
  name: string;
  extends?: string;
  describe?: string;
  add(ctx: C): void | Promise<void>;
}

export const defineWorld = <C extends WorldContext = WorldContext>(
  w: WorldDefinition<C>,
): WorldDefinition<C> => w;

export function worldChain<C extends WorldContext>(
  worlds: readonly WorldDefinition<C>[],
  name: string,
): WorldDefinition<C>[] {
  const byName = new Map(worlds.map((w) => [w.name, w]));
  const chain: WorldDefinition<C>[] = [];
  for (let at: string | undefined = name; at !== undefined; at = byName.get(at)?.extends) {
    const w = byName.get(at);
    if (!w)
      throw new Error(`There is no world “${at}”: there is ${[...byName.keys()].join(', ') || 'none'}.`);
    if (chain.includes(w)) throw new Error(`The worlds extend in a circle at “${at}”.`);
    chain.unshift(w);
  }
  return chain;
}

export async function buildWorld<C extends WorldContext>(
  worlds: readonly WorldDefinition<C>[],
  name: string,
  ctx: Omit<C, 'world'>,
): Promise<string[]> {
  const chain = worldChain(worlds, name);
  const full = { ...ctx, world: name } as C;
  for (const w of chain) await w.add(full);
  return chain.map((w) => w.name);
}

export async function worldMain(
  worlds: readonly WorldDefinition[],
  argv: readonly string[] = process.argv.slice(2),
): Promise<void> {
  const [name, ...rest] = argv;
  if (!name) {
    process.stderr.write(`Name a world: ${worlds.map((w) => w.name).join(', ')}.\n`);
    process.exitCode = 2;
    return;
  }
  const args: Record<string, string> = {};
  for (let i = 0; i < rest.length; i += 2)
    if (rest[i]?.startsWith('--') && rest[i + 1] !== undefined) args[rest[i]!.slice(2)] = rest[i + 1]!;
  try {
    const built = await buildWorld(worlds, name, {
      url: args.url ?? process.env.REHEARSE_URL ?? null,
      args,
      shared: {},
    });
    process.stdout.write(`${JSON.stringify({ v: 1, world: name, built })}\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
