import type { Detected, Finding } from './finding.ts';
import { keysOf } from './keys.ts';
import { buildsOf, prepareOf } from './prepare.ts';
import { defaultBranch, readRepository } from './repository.ts';
import { scenariosOf } from './scenarios.ts';
import { quoted } from './scripts.ts';
import { servicesOf } from './services.ts';
import { manifestText } from './write.ts';

export interface Detection {
  text: string;
  detected: Detected;
}

export function detect(root: string): Detection {
  const repo = readRepository(root);
  const branch = defaultBranch(root);
  const found = servicesOf(repo);
  const keys = keysOf(repo, found.services);
  const scenarios = scenariosOf(repo, found.services);
  const prepare = prepareOf(repo, buildsOf(repo, found.services, scenarios.pieceDirs));
  const findings: Finding[] = [
    ...(branch
      ? [{ kind: 'base', from: branch.from, written: true, why: `${branch.branch}, the default branch` }]
      : []),
    ...prepare.findings,
    ...found.findings,
    ...keys.findings,
    ...scenarios.findings,
    ...(repo.git && !repo.ignored('.rehearse/runs')
      ? [
          {
            kind: 'gitignore',
            from: '.gitignore',
            written: false,
            why: "Rehearse keeps base checkouts, its cache and runs in .rehearse/, and git doesn't ignore it.",
            next: 'Add .rehearse/ to .gitignore.',
          },
        ]
      : []),
  ];
  const base = branch?.branch ?? 'main';
  const against = branch && !branch.local ? `origin/${base}` : base;
  return {
    text: manifestText({
      base: branch,
      prepare: prepare.command === null ? null : { command: prepare.command, from: prepare.from },
      services: found.services,
      keys: keys.keys,
      blocks: scenarios.blocks,
      prefix: repo.prefix,
    }),
    detected: {
      base,
      findings,
      next: ['rehearse check', 'rehearse list', `rehearse compare --base ${quoted(against)}`],
    },
  };
}
