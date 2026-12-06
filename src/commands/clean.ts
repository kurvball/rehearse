import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Command } from './command.ts';
import { checkoutOf, manifestOf, said } from './command.ts';
import { evict } from '../git/index.ts';
import { evictCopies } from '../repositories/index.ts';
import { stateDir } from '../services/index.ts';

const DAY = 24 * 60 * 60 * 1000;

export const clean: Command = {
  name: 'clean',
  summary:
    "Removes base checkouts beyond the budget, and runs, comparisons and pieces' Vite caches older than a week. Keeps the cache.",
  usage: 'rehearse clean [--all] [--json]\n\n--all also removes every base checkout and the baseline cache.',
  spec: { valued: [], bare: ['all'] },
  async run(args, ctx) {
    const m = manifestOf(ctx);
    const repo = checkoutOf(m, null, ctx.cwd);
    const all = args.flags.has('all');
    const budgeted = all ? { ...m, budget: { ...m.budget, checkouts: 0 } } : m;
    const removed: string[] = [
      ...evict(budgeted, repo),
      ...Object.keys(m.repositories).flatMap((name) => evictCopies(budgeted, name)),
    ];
    for (const folder of ['runs', 'compare', 'pieces', ...(all ? ['cache'] : [])]) {
      const dir = path.join(stateDir(m.dir), folder);
      if (!existsSync(dir)) continue;
      for (const entry of readdirSync(dir)) {
        const at = path.join(dir, entry);
        if (entry === 'latest.json' || entry === 'latest-partial.json') continue;
        if (all || Date.now() - statSync(at).mtimeMs > 7 * DAY) {
          rmSync(at, { recursive: true, force: true });
          removed.push(at);
        }
      }
    }
    return said(
      { v: 1, removed },
      removed.length
        ? `Removed ${removed.length}:\n${removed.map((r) => `  ${r}`).join('\n')}\n`
        : 'Nothing to remove.\n',
    );
  },
};
