import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [fixture, into] = process.argv.slice(2);
const repo = path.resolve(into);
const cli = path.resolve('src/cli.ts');
const sameEveryRun = '2026-01-01T00:00:00Z';
const env = {
  ...process.env,
  GIT_AUTHOR_NAME: 'Rehearse',
  GIT_AUTHOR_EMAIL: 'rehearse@example.com',
  GIT_COMMITTER_NAME: 'Rehearse',
  GIT_COMMITTER_EMAIL: 'rehearse@example.com',
  GIT_AUTHOR_DATE: sameEveryRun,
  GIT_COMMITTER_DATE: sameEveryRun,
};
const git = (...args) =>
  execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd: repo, env, stdio: 'ignore' });

cpSync(fixture, repo, { recursive: true });
writeFileSync(path.join(repo, '.gitignore'), '.rehearse/\n');
git('init', '-q', '-b', 'main');
git('add', '-A');
git('commit', '-qm', 'The shop');

const answer = (...args) => {
  const ran = spawnSync(process.execPath, [cli, 'answer', ...args, '--json'], {
    cwd: repo,
    env,
    encoding: 'utf8',
  });
  return { exit: ran.status, json: JSON.parse(ran.stdout.trim().split('\n').at(-1)) };
};
const id = 'flows/basket.flow.yaml';
process.stdout.write(
  `${JSON.stringify(
    {
      byAPerson: answer(id, '--works', '--by', 'person:Robin', '--note', 'Adds two.'),
      byAnAgentForThem: answer(id, '--doesnt', '--by', 'agent:Lead', '--for', 'Robin', '--mode', 'diff'),
      sayingNoOne: answer(id, '--works'),
      noSuchScenario: answer('flows/nothing.flow.yaml', '--works', '--by', 'person:Robin'),
    },
    null,
    2,
  )}\n`,
);
