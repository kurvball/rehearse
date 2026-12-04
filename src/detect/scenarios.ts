import path from 'node:path';
import { counted, GUIDE, type Finding } from './finding.ts';
import { either, extensionsOf, globOf, unreadable } from './globs.ts';
import { PIECE, piecesOf, type PiecesBlock } from './pieces.ts';
import { readText, within, type Repository } from './repository.ts';
import type { Service } from './services.ts';

export interface Blocks {
  pieces: PiecesBlock | null;
  flows: { paths: string[]; service: string | null; count: number } | null;
  calls: { paths: string[]; service: string | null; count: number } | null;
  files: { paths: string[]; count: number } | null;
}

const CALL = /\.hurl$/;
const FILE_SCENARIO = /\.rehearse\.yaml$/;
const FLOW = /\.flow\.(ya?ml)$/;
const REACH = /(?:^|\/)(?:reach|[^/]+\.reach)\.(ts|mts|js|mjs)$/;
const OPENAPI = /(?:^|\/)(?:openapi|swagger)\.(?:ya?ml|json)$/;
const PLAYWRIGHT = /(?:^|\/)playwright\.config\.[cm]?[jt]s$/;
const SENT_AS = /^[ \t]*Authorization[ \t]*:[^\n]*?\{\{\s*([A-Za-z_][\w-]*)\s*\}\}/gim;

function servedBy(services: readonly Service[], files: readonly string[], node: boolean): string | null {
  const ranked = services
    .map((s) => ({ s, holds: files.filter((f) => within(s.pkg.dir, f)).length }))
    .filter((r) => r.holds > 0)
    .sort((a, b) => b.holds - a.holds || b.s.pkg.dir.length - a.s.pkg.dir.length);
  return (ranked[0]?.s ?? services.find((s) => (s.server === 'node') === node) ?? services[0])?.name ?? null;
}

function sentAs(texts: readonly string[]): string[] {
  const people = new Set<string>();
  for (const text of texts) for (const m of text.matchAll(SENT_AS)) people.add(m[1]!);
  return [...people].sort();
}

const shortList = (items: readonly string[]): string =>
  `${items.slice(0, 3).join(', ')}${items.length > 3 ? ` and ${items.length - 3} more` : ''}`;

function calls(
  repo: Repository,
  files: readonly string[],
  services: readonly Service[],
  fallback: string | null,
): { block: Blocks['calls']; finding: Finding } {
  const texts = files.map((f) => readText(path.join(repo.root, f)) ?? '');
  const glob = globOf(files, '*.hurl');
  const askApi = texts.some((t) => /\{\{\s*api\s*\}\}/.test(t));
  const many = counted(files.length, '.hurl file', '.hurl files');
  const one = files.length === 1;
  if (askApi && services.length === 0)
    return {
      block: null,
      finding: {
        kind: 'calls',
        from: glob,
        count: files.length,
        written: false,
        why: `${many} ${one ? 'sends' : 'send'} to {{api}}, and no service was found to answer ${one ? 'it' : 'them'}.`,
        next: `Write the service that answers them under services, then add calls: ['${glob}'].`,
      },
    };
  const chosen = askApi ? servedBy(services, files, true) : null;
  const people = sentAs(texts);
  return {
    block: { paths: [glob], service: chosen !== fallback ? chosen : null, count: files.length },
    finding: {
      kind: 'calls',
      from: glob,
      count: files.length,
      written: true,
      why: `${many}${chosen ? `, sent to ${chosen}` : ''}`,
      ...(people.length > 0 && {
        next: `They use ${shortList(people.map((p) => `{{${p}}}`))}: say who signs in under people and signIn: ${GUIDE}/concepts/blocks/#people`,
      }),
    },
  };
}

function flows(
  repo: Repository,
  files: readonly string[],
  services: readonly Service[],
  fallback: string | null,
): { block: Blocks['flows']; findings: Finding[] } {
  const findings: Finding[] = [];
  const yaml = files.filter((f) => FLOW.test(f));
  const broken = yaml.length ? unreadable(repo, yaml, 'flow') : null;
  const yamlGlob = yaml.length ? globOf(yaml, `*.flow.${either(extensionsOf(yaml, FLOW))}`) : null;
  if (broken && yamlGlob)
    findings.push({
      kind: 'flows',
      from: broken.file,
      written: false,
      why: `${broken.says} It doesn't read as a flow, so ${yamlGlob} would fail rehearse check.`,
      next: `Fix it to the flow format (${GUIDE}/reference/scenario-files/), then add flows: ['${yamlGlob}'].`,
    });
  const reach = files.filter((f) => {
    if (!REACH.test(f)) return false;
    const text = readText(path.join(repo.root, f)) ?? '';
    return /\bexport\s+default\b/.test(text) && /\bsteps\s*:/.test(text);
  });
  const plain = reach.some((f) => path.posix.basename(f).startsWith('reach.'));
  const named = reach.some((f) => !path.posix.basename(f).startsWith('reach.'));
  const stem = plain && named ? '{reach,*.reach}' : plain ? 'reach' : '*.reach';
  const read = [...(broken ? [] : yaml), ...reach];
  const paths = [
    ...(yamlGlob && !broken ? [yamlGlob] : []),
    ...(reach.length ? [globOf(reach, `${stem}.${either(extensionsOf(reach, REACH))}`)] : []),
  ];
  if (paths.length === 0) return { block: null, findings };
  const chosen = servedBy(services, read, false);
  findings.unshift({
    kind: 'flows',
    from: paths.join(', '),
    count: read.length,
    written: true,
    why: `${counted(read.length, 'flow file', 'flow files')}${chosen ? `, opening ${chosen}` : ''}`,
  });
  return {
    block: { paths, service: chosen !== fallback ? chosen : null, count: read.length },
    findings,
  };
}

function fileScenarios(
  repo: Repository,
  files: readonly string[],
): { block: Blocks['files']; finding: Finding } {
  const glob = globOf(files, '*.rehearse.yaml');
  const broken = unreadable(repo, files, 'file-scenario');
  if (broken)
    return {
      block: null,
      finding: {
        kind: 'files',
        from: broken.file,
        written: false,
        why: `${broken.says} It doesn't read as a file scenario, so ${glob} would fail rehearse check.`,
        next: `Fix it to the file scenario format (${GUIDE}/reference/scenario-files/), then add files: ['${glob}'].`,
      },
    };
  return {
    block: { paths: [glob], count: files.length },
    finding: {
      kind: 'files',
      from: glob,
      count: files.length,
      written: true,
      why: counted(files.length, 'file scenario', 'file scenarios'),
    },
  };
}

export function scenariosOf(
  repo: Repository,
  services: readonly Service[],
): { blocks: Blocks; findings: Finding[]; pieceDirs: string[] } {
  const of = (re: RegExp) => repo.files.filter((f) => re.test(f));
  const fallback = services.some((s) => s.name === 'api') ? 'api' : (services[0]?.name ?? null);
  const pieces = piecesOf(repo, of(PIECE));
  const flow = flows(repo, of(FLOW).concat(of(REACH)), services, fallback);
  const hurl = of(CALL);
  const call = hurl.length ? calls(repo, hurl, services, fallback) : null;
  const scenarioFiles = of(FILE_SCENARIO);
  const file = scenarioFiles.length ? fileScenarios(repo, scenarioFiles) : null;
  const findings = [
    ...pieces.findings,
    ...flow.findings,
    ...(call ? [call.finding] : []),
    ...(file ? [file.finding] : []),
  ];
  for (const from of of(OPENAPI))
    findings.push({
      kind: 'openapi',
      from,
      written: false,
      why: "Rehearse compares calls written in Hurl, and doesn't read an OpenAPI description.",
      next: `Write a .hurl file beside the handlers, one call for each answer that matters: ${GUIDE}/guides/calls/`,
    });
  for (const from of of(PLAYWRIGHT))
    findings.push({
      kind: 'playwright',
      from,
      written: false,
      why: "Rehearse doesn't run Playwright tests: it compares flows, the steps a person takes, by accessible name.",
      next: `Write a *.flow.yaml for each path that matters: ${GUIDE}/guides/flows/. A future rehearse record will write one from a session you drive.`,
    });
  return {
    blocks: {
      pieces: pieces.block,
      flows: flow.block,
      calls: call?.block ?? null,
      files: file?.block ?? null,
    },
    findings,
    pieceDirs: pieces.dirs,
  };
}
