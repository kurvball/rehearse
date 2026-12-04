import { appendFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export interface Annotation {
  file: string;
  line?: number;
  endLine?: number;
  level: 'error' | 'warning' | 'notice';
  title?: string;
  message: string;
}

export interface Link {
  title: string;
  url: string;
  kind?: string;
}

export interface Answer {
  v: 1;
  ok: boolean;
  summary: string;
  details?: string;
  annotations?: Annotation[];
  links?: Link[];
}

export const MARKER = '<!-- rehearse:report -->';
const ANNOTATIONS_GITHUB_SHOWS = 10;

const escapeData = (text: string) => text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escapeProperty = (text: string) => escapeData(text).replace(/:/g, '%3A').replace(/,/g, '%2C');

export function annotationCommand(a: Annotation): string {
  const properties = [
    `file=${escapeProperty(a.file)}`,
    ...(a.line ? [`line=${a.line}`] : []),
    ...(a.endLine ? [`endLine=${a.endLine}`] : []),
    ...(a.title ? [`title=${escapeProperty(a.title)}`] : []),
  ];
  return `::${a.level} ${properties.join(',')}::${escapeData(a.message)}`;
}

export function annotationCommands(answer: Answer): string[] {
  const of = (level: Annotation['level']) =>
    (answer.annotations ?? []).filter((a) => a.level === level).slice(0, ANNOTATIONS_GITHUB_SHOWS);
  return [...of('error'), ...of('warning'), ...of('notice')].map(annotationCommand);
}

export function reportOf(answer: Answer | null, o: { code: string; stageArtifact: string | null }): string {
  if (!answer)
    return [
      '### Rehearse',
      '',
      `Rehearse couldn't compare this change (exit ${o.code || 'none'}): the run's log says why.`,
    ].join('\n');
  const links = [
    ...(answer.links ?? []),
    ...(o.stageArtifact ? [{ title: 'Static stage (artifact)', url: o.stageArtifact }] : []),
  ];
  return [
    `### Rehearse: ${answer.ok ? 'passes' : "doesn't pass"}`,
    '',
    answer.details?.trim() || answer.summary,
    ...(links.length ? ['', links.map((l) => `[${l.title}](${l.url})`).join(' · ')] : []),
  ].join('\n');
}

interface Asked {
  api: string;
  repository: string;
  number: number;
  token: string;
  fetch: typeof fetch;
}

async function call(a: Asked, method: string, path: string, body?: unknown): Promise<Response> {
  return a.fetch(`${a.api}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${a.token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
}

export async function postReport(a: Asked, report: string): Promise<'created' | 'updated' | string> {
  const body = `${MARKER}\n${report}`;
  for (let page = 1; page <= 20; page += 1) {
    const listed = await call(
      a,
      'GET',
      `/repos/${a.repository}/issues/${a.number}/comments?per_page=100&page=${page}`,
    );
    if (!listed.ok) return `Rehearse can't read the pull request's comments (${listed.status}).`;
    const comments = (await listed.json()) as { id: number; body?: string }[];
    const ours = comments.find((c) => c.body?.startsWith(MARKER));
    if (ours) {
      const updated = await call(a, 'PATCH', `/repos/${a.repository}/issues/comments/${ours.id}`, { body });
      return updated.ok ? 'updated' : `Rehearse can't update its comment (${updated.status}).`;
    }
    if (comments.length < 100) break;
  }
  const created = await call(a, 'POST', `/repos/${a.repository}/issues/${a.number}/comments`, { body });
  return created.ok
    ? 'created'
    : `Rehearse can't comment (${created.status}): a pull request from a fork gets a read-only token. The job summary has the report.`;
}

function answerIn(file: string): Answer | null {
  try {
    const answer = JSON.parse(readFileSync(file, 'utf8')) as Answer;
    return answer && answer.v === 1 && typeof answer.summary === 'string' ? answer : null;
  } catch {
    return null;
  }
}

async function main(env: NodeJS.ProcessEnv): Promise<void> {
  const answer = answerIn(env.REHEARSE_ANSWER ?? '');
  const report = reportOf(answer, {
    code: env.REHEARSE_CODE ?? '',
    stageArtifact: env.REHEARSE_STAGE_ARTIFACT || null,
  });
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${report}\n`);
  if (answer) for (const line of annotationCommands(answer)) process.stdout.write(`${line}\n`);
  const number = Number(env.REHEARSE_PULL_REQUEST);
  if (env.REHEARSE_COMMENT !== 'true' || !Number.isInteger(number) || number < 1) return;
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPOSITORY) {
    process.stdout.write('::notice::Rehearse has no token or repository to comment with.\n');
    return;
  }
  const posted = await postReport(
    {
      api: env.GITHUB_API_URL ?? 'https://api.github.com',
      repository: env.GITHUB_REPOSITORY,
      number,
      token: env.GITHUB_TOKEN,
      fetch,
    },
    report,
  );
  process.stdout.write(
    posted === 'created' || posted === 'updated'
      ? `Rehearse's comment on #${number}: ${posted}.\n`
      : `::warning::${escapeData(posted)}\n`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main(process.env);
