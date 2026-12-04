import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [fixture, into] = process.argv.slice(2);
const repo = path.resolve(into);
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

mkdirSync(repo, { recursive: true });
cpSync(path.join(fixture, 'base'), repo, { recursive: true });
writeFileSync(path.join(repo, '.gitignore'), '.rehearse\n');
git('init', '-q', '-b', 'main');
git('add', '-A');
git('commit', '-qm', 'The shop');
git('checkout', '-qb', 'change');
cpSync(path.join(fixture, 'head'), repo, { recursive: true });
git('add', '-A');
git('commit', '-qm', 'A change with one scenario of each verdict');
