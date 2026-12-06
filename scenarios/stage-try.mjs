import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { loadManifest } from '../src/manifest/index.ts';
import { startStage } from '../src/stage/index.ts';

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

cpSync(fixture, repo, { recursive: true });
writeFileSync(path.join(repo, '.gitignore'), '.rehearse/\n');
git('init', '-q', '-b', 'main');
git('config', 'user.name', 'Robin');
git('add', '-A');
git('commit', '-qm', 'The shop');

const stage = await startStage({
  manifest: loadManifest(path.join(repo, 'rehearse.yaml')),
  repo,
  cwd: repo,
  head: null,
  base: null,
  port: 0,
  progress: () => undefined,
});
const ask = async (p, body) =>
  (
    await fetch(new URL(p, stage.url), {
      ...(body && {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { 'content-type': 'application/json' },
      }),
    })
  ).json();
try {
  const id = 'flows/basket.flow.yaml';
  const { you } = await ask('/api/index');
  await ask('/api/try', { id, works: true, note: 'Adds two.', mode: 'head', speaker: you });
  await ask('/api/try', {
    id,
    works: false,
    note: 'The basket says 1.',
    mode: 'diff',
    speaker: { kind: 'agent', name: 'Lead', onBehalfOf: 'Robin' },
  });
  await ask('/api/try', { id, works: true, mode: 'base' });
  const refused = await ask('/api/try', { id, works: true, speaker: { kind: 'robot', name: 'Lead' } });
  const tries = readFileSync(path.join(repo, '.rehearse', 'tries.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  process.stdout.write(`${JSON.stringify({ you, tries, refused }, null, 2)}\n`);
} finally {
  await stage.close();
}
