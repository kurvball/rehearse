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

const step = (...args) => {
  const ran = spawnSync(process.execPath, [cli, 'stage', ...args, '--json'], {
    cwd: repo,
    env,
    encoding: 'utf8',
  });
  return { step: args.join(' '), exit: ran.status, json: JSON.parse(ran.stdout.trim().split('\n').at(-1)) };
};

const steps = [step('status'), step('stop')];
const started = step('start', '--base', 'main');
steps.push(started);
try {
  steps.push(step('status'), step('start'));
} finally {
  steps.push(step('stop'));
}
steps.push(step('status'));

const { pid, port, since } = started.json.stage ?? {};
const stable = JSON.stringify(steps)
  .replaceAll(`127.0.0.1:${port}/`, '127.0.0.1:{{port}}/')
  .replaceAll(`"port":${port}`, '"port":"{{port}}"')
  .replaceAll(`"pid":${pid}`, '"pid":"{{pid}}"')
  .replaceAll(`(pid ${pid})`, '(pid {{pid}})')
  .replaceAll(`"since":"${since}"`, '"since":"{{time}}"');
process.stdout.write(`${JSON.stringify(JSON.parse(stable), null, 2)}\n`);
