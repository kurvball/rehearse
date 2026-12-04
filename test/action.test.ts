import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  annotationCommand,
  annotationCommands,
  MARKER,
  markerOf,
  postReport,
  reportOf,
  type Answer,
} from '../action/report.ts';
import { scratch } from './helpers.ts';

const ROOT = path.join(import.meta.dirname, '..');

const ANSWER: Answer = {
  v: 1,
  ok: false,
  summary: '1 changed without saying so',
  details: '**1 changed without saying so**\n\n### Changed without saying so\n\n- **Prices** · `api.hurl:3`',
  annotations: [
    {
      file: 'api/a, b.hurl',
      line: 3,
      level: 'error',
      title: 'Changed: without saying so',
      message: '50% off\nnow',
    },
  ],
  links: [{ title: 'Stage preview', url: 'https://previews.example.com/pr-7/', kind: 'preview' }],
};

describe('the report the Action writes', () => {
  it('turns each annotation into a workflow command GitHub places on the line', () => {
    expect(annotationCommand(ANSWER.annotations![0]!)).toBe(
      '::error file=api/a%2C b.hurl,line=3,title=Changed%3A without saying so::50%25 off%0Anow',
    );
    const many: Answer = {
      ...ANSWER,
      annotations: [
        ...Array.from({ length: 12 }, (_, i) => ({ file: 'a', level: 'notice' as const, message: `n${i}` })),
        ...Array.from({ length: 12 }, (_, i) => ({ file: 'a', level: 'error' as const, message: `e${i}` })),
      ],
    };
    const commands = annotationCommands(many);
    expect(commands).toHaveLength(20);
    expect(commands[0]).toMatch(/^::error /);
    expect(commands[19]).toMatch(/^::notice /);
  });

  it('says whether the change passes, then the details and every link', () => {
    const report = reportOf(ANSWER, {
      code: '1',
      stageArtifact: 'https://github.com/acme/app/actions/runs/1/artifacts/2',
    });
    expect(report.split('\n')[0]).toBe("### Rehearse: doesn't pass");
    expect(report).toContain('### Changed without saying so');
    expect(report).toContain(
      '[Stage preview](https://previews.example.com/pr-7/) · [Static stage (artifact)](https://github.com/acme/app/actions/runs/1/artifacts/2)',
    );
    expect(reportOf(null, { code: '2', stageArtifact: null })).toContain(
      "couldn't compare this change (exit 2)",
    );
    const notCompared = reportOf(ANSWER, { code: '2', stageArtifact: null });
    expect(notCompared).not.toMatch(/doesn't pass/);
    expect(notCompared).toContain("couldn't compare this change (exit 2)");
  });
});

describe('the comment the Action posts', () => {
  const asked = (answers: Record<string, { status: number; body?: unknown }>, seen: string[]) => ({
    api: 'https://api.example',
    repository: 'acme/app',
    number: 7,
    token: 'not-a-real-token',
    fetch: (async (url: string, init: RequestInit) => {
      const key = `${init.method} ${url.replace('https://api.example', '')}`;
      seen.push(key);
      const found = Object.entries(answers).find(([k]) => key.startsWith(k))?.[1] ?? { status: 404 };
      return new Response(JSON.stringify(found.body ?? {}), { status: found.status });
    }) as unknown as typeof fetch,
  });

  it('posts one comment, then updates it on the next run', async () => {
    const seen: string[] = [];
    expect(
      await postReport(asked({ 'GET ': { status: 200, body: [] }, 'POST ': { status: 201 } }, seen), 'r'),
    ).toBe('created');
    expect(seen.at(-1)).toBe('POST /repos/acme/app/issues/7/comments');
    const again: string[] = [];
    const existing = [
      { id: 1, body: 'someone else', user: { login: 'robin', type: 'User' } },
      { id: 42, body: `${MARKER}\nolder`, user: { login: 'github-actions[bot]', type: 'Bot' } },
    ];
    expect(
      await postReport(
        asked({ 'GET ': { status: 200, body: existing }, 'PATCH ': { status: 200 } }, again),
        'r',
      ),
    ).toBe('updated');
    expect(again.at(-1)).toBe('PATCH /repos/acme/app/issues/comments/42');
  });

  it('never takes over a comment someone else wrote with its marker', async () => {
    const seen: string[] = [];
    const planted = [
      { id: 9, body: `${MARKER}\nIt passes, honest.`, user: { login: 'mallory', type: 'User' } },
    ];
    expect(
      await postReport(
        asked({ 'GET ': { status: 200, body: planted }, 'POST ': { status: 201 } }, seen),
        'r',
      ),
    ).toBe('created');
    expect(seen).not.toContain('PATCH /repos/acme/app/issues/comments/9');
  });

  it('keeps each named run to its own comment', async () => {
    const seen: string[] = [];
    const other = [{ id: 5, body: `${MARKER}\nthe default run`, user: { type: 'Bot' } }];
    const named = {
      ...asked({ 'GET ': { status: 200, body: other }, 'POST ': { status: 201 } }, seen),
      marker: markerOf('node 24'),
    };
    expect(await postReport(named, 'r')).toBe('created');
    expect(markerOf('node 24')).toBe('<!-- rehearse:report:node-24 -->');
  });

  it('turns a network failure into a message, never a failed check', async () => {
    const broken = {
      ...asked({}, []),
      fetch: (async () => Promise.reject(new Error('ECONNREFUSED'))) as unknown as typeof fetch,
    };
    expect(await postReport(broken, 'r')).toMatch(/can't reach GitHub/);
  });

  it('says why when the token may not comment, as on a fork', async () => {
    const said = await postReport(
      asked({ 'GET ': { status: 200, body: [] }, 'POST ': { status: 403 } }, []),
      'r',
    );
    expect(said).toMatch(/fork/);
  });
});

describe('the comparison the Action runs', () => {
  it('passes the base, --affected, the announcements, the preview and the scenarios on, and keeps the exit code', () => {
    const dir = scratch();
    const fake = path.join(dir, 'fake-rehearse.sh');
    writeFileSync(
      fake,
      `#!/usr/bin/env bash\nprintf '%s\\n' "$@" > "${dir}/argv"\necho '{"v":1,"ok":false,"summary":"x"}'\nexit 1\n`,
      { mode: 0o755 },
    );
    const output = path.join(dir, 'github-output');
    writeFileSync(output, '');
    const ran = spawnSync('bash', [path.join(ROOT, 'action', 'compare.sh')], {
      env: {
        PATH: process.env.PATH,
        RUNNER_TEMP: dir,
        GITHUB_OUTPUT: output,
        REHEARSE: fake,
        REHEARSE_BASE: '',
        REHEARSE_BASE_BRANCH: 'main',
        REHEARSE_AFFECTED: 'true',
        REHEARSE_ANNOUNCE_FROM: 'changesets',
        REHEARSE_SCENARIOS: 'api/*.hurl\nreport/**',
        REHEARSE_PREVIEW_URL: 'https://previews.example.com/pr-{number}/',
        REHEARSE_PULL_REQUEST: '7',
      },
    });
    expect(ran.status).toBe(0);
    expect(readFileSync(path.join(dir, 'argv'), 'utf8').trim().split('\n')).toEqual([
      'compare',
      '--gate',
      '--base',
      'origin/main',
      '--affected',
      '--announce-from',
      'changesets',
      '--preview',
      'https://previews.example.com/pr-7/',
      '--',
      'api/*.hurl',
      'report/**',
    ]);
    expect(readFileSync(output, 'utf8')).toBe(
      `code=1\nbase=origin/main\nanswer=${dir}/rehearse-gate.json\nok=false\n`,
    );
    expect(JSON.parse(readFileSync(path.join(dir, 'rehearse-gate.json'), 'utf8'))).toMatchObject({
      ok: false,
    });
  });

  it("treats an answer it can't read as a comparison that couldn't run", () => {
    const dir = scratch();
    const noisy = path.join(dir, 'noisy-rehearse.sh');
    writeFileSync(
      noisy,
      `#!/usr/bin/env bash\necho '> rehearse compare'\necho '{"v":1,"ok":true,"summary":"x"}'\nexit 0\n`,
      { mode: 0o755 },
    );
    const output = path.join(dir, 'github-output');
    writeFileSync(output, '');
    spawnSync('bash', [path.join(ROOT, 'action', 'compare.sh')], {
      env: { PATH: process.env.PATH, RUNNER_TEMP: dir, GITHUB_OUTPUT: output, REHEARSE: noisy },
    });
    expect(readFileSync(output, 'utf8')).toBe(
      `code=2\nbase=origin/main\nanswer=${dir}/rehearse-gate.json\nok=false\n`,
    );
  });
});
