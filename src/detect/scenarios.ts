import path from 'node:path';
import { counted, GUIDE, type Finding } from './finding.ts';
import { declares, isFile, joined, readText, within, type Repository } from './repository.ts';
import type { Service } from './services.ts';

export interface Blocks {
  pieces: { paths: string[]; preview: string | null; count: number; previewFile: string | null } | null;
  flows: { paths: string[]; service: string | null; count: number } | null;
  calls: { paths: string[]; service: string | null; count: number } | null;
  files: { paths: string[]; count: number } | null;
}

const PIECE = /\.stories\.(tsx|jsx|ts|js)$/;
const CALL = /\.hurl$/;
const FILE_SCENARIO = /\.rehearse\.yaml$/;
const FLOW = /\.flow\.(ya?ml)$/;
const REACH = /(?:^|\/)(?:reach|[^/]+\.reach)\.(ts|mts|js|mjs)$/;
const OPENAPI = /(?:^|\/)(?:openapi|swagger)\.(?:ya?ml|json)$/;
const PLAYWRIGHT = /(?:^|\/)playwright\.config\.[cm]?[jt]s$/;
const PREVIEWS = ['tsx', 'ts', 'jsx', 'js', 'mjs', 'mts'].map((ext) => `.storybook/preview.${ext}`);
const VARIABLE = /\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/g;
const CAPTURED =
  /^\s*([A-Za-z_][\w-]*)\s*:\s*(?:jsonpath|header|cookie|body|xpath|regex|variable|status|url|duration|certificate|bytes|sha256|md5|redirects)\b/gm;

function commonDir(files: readonly string[]): string {
  let common: string[] | null = null;
  for (const file of files) {
    const parts = path.posix
      .dirname(file)
      .split('/')
      .filter((p) => p !== '.');
    if (common === null) common = parts;
    else {
      let i = 0;
      while (i < common.length && common[i] === parts[i]) i += 1;
      common = common.slice(0, i);
    }
  }
  return (common ?? []).join('/');
}

const either = (values: readonly string[]): string => {
  const unique = [...new Set(values)].sort();
  return unique.length === 1 ? unique[0]! : `{${unique.join(',')}}`;
};

const globOf = (files: readonly string[], name: string): string => joined(commonDir(files), '**', name);

const extensionsOf = (files: readonly string[], re: RegExp): string[] =>
  files.map((f) => re.exec(f)?.[1] ?? '').filter(Boolean);

interface Group {
  dir: string;
  files: string[];
  missing: string[];
}

function pieceGroups(repo: Repository, stories: readonly string[]): Group[] {
  const memo = new Map<string, string[]>();
  const lacks = (dir: string) => {
    if (!memo.has(dir))
      memo.set(
        dir,
        ['vite', 'react'].filter((name) => !declares(repo, dir, name)),
      );
    return memo.get(dir)!;
  };
  const groups = new Map<string, Group>();
  for (const file of stories) {
    let nearest: Group | null = null;
    let renders: Group | null = null;
    for (let dir = joined(path.posix.dirname(file)); renders === null; dir = joined(dir, '..')) {
      if (isFile(path.join(repo.root, dir, 'package.json'))) {
        const missing = lacks(dir);
        if (missing.length === 0) renders = { dir, files: [], missing };
        else nearest ??= { dir, files: [], missing };
      }
      if (dir === '') break;
    }
    const group = renders ?? nearest ?? { dir: '', files: [], missing: ['vite', 'react'] };
    const key = `${group.dir}\0${group.missing.join()}`;
    if (!groups.has(key)) groups.set(key, group);
    groups.get(key)!.files.push(file);
  }
  return [...groups.values()];
}

function previewOf(repo: Repository, dir: string): string | null {
  for (let at = dir; ; at = joined(at, '..')) {
    const found = PREVIEWS.map((p) => joined(at, p)).find((f) => isFile(path.join(repo.root, f)));
    if (found) return found;
    if (at === '') return null;
  }
}

function pieces(
  repo: Repository,
  stories: readonly string[],
): { block: Blocks['pieces']; findings: Finding[]; dirs: string[] } {
  const findings: Finding[] = [];
  const paths: string[] = [];
  const dirs: string[] = [];
  let preview: { file: string; relative: string } | null = null;
  let count = 0;
  for (const group of pieceGroups(repo, stories)) {
    const glob = globOf(group.files, `*.stories.${either(extensionsOf(group.files, PIECE))}`);
    const where = group.dir || 'the root package';
    if (group.missing.length) {
      findings.push({
        kind: 'pieces',
        from: glob,
        count: group.files.length,
        written: false,
        why: `${counted(group.files.length, 'story file', 'story files')} in ${where}, which has no ${group.missing.join(' or ')}: Rehearse renders pieces with their package's own Vite and React.`,
        next: `Add ${group.missing.join(' and ')} to its devDependencies, then add a pieces block: ${GUIDE}/guides/pieces/`,
      });
      continue;
    }
    const file = previewOf(repo, group.dir);
    preview ??= file ? { file, relative: path.posix.relative(group.dir || '.', file) } : null;
    paths.push(glob);
    dirs.push(group.dir);
    count += group.files.length;
    findings.push({
      kind: 'pieces',
      from: glob,
      count: group.files.length,
      written: true,
      why: `${counted(group.files.length, 'story file', 'story files')}, rendered with the Vite and React of ${where}${file ? `, and ${file}` : ''}`,
    });
  }
  return {
    block: paths.length
      ? { paths, preview: preview?.relative ?? null, previewFile: preview?.file ?? null, count }
      : null,
    findings,
    dirs,
  };
}

function servedBy(services: readonly Service[], files: readonly string[], node: boolean): string | null {
  const ranked = services
    .map((s) => ({ s, holds: files.filter((f) => within(s.pkg.dir, f)).length }))
    .filter((r) => r.holds > 0)
    .sort((a, b) => b.holds - a.holds || b.s.pkg.dir.length - a.s.pkg.dir.length);
  return (ranked[0]?.s ?? services.find((s) => (s.server === 'node') === node) ?? services[0])?.name ?? null;
}

function peopleIn(texts: readonly string[]): string[] {
  const named = new Set<string>();
  const captured = new Set<string>();
  for (const text of texts) {
    for (const m of text.matchAll(VARIABLE)) named.add(m[1]!);
    for (const m of text.matchAll(CAPTURED)) captured.add(m[1]!);
  }
  return [...named].filter((n) => n !== 'api' && !n.endsWith('_url') && !captured.has(n)).sort();
}

const shortList = (items: readonly string[]): string =>
  `${items.slice(0, 3).join(', ')}${items.length > 3 ? ` and ${items.length - 3} more` : ''}`;

function calls(
  repo: Repository,
  files: readonly string[],
  services: readonly Service[],
  fallback: string | null,
) {
  const texts = files.map((f) => readText(path.join(repo.root, f)) ?? '');
  const glob = globOf(files, '*.hurl');
  const askApi = texts.some((t) => /\{\{\s*api\s*\}\}/.test(t));
  const many = counted(files.length, '.hurl file', '.hurl files');
  if (askApi && services.length === 0)
    return {
      block: null,
      finding: {
        kind: 'calls',
        from: glob,
        count: files.length,
        written: false,
        why: `${many} ${files.length === 1 ? 'sends' : 'send'} to {{api}}, and no service was found to answer ${files.length === 1 ? 'it' : 'them'}.`,
        next: `Write the service that answers them under services, then add calls: ['${glob}'].`,
      },
    };
  const chosen = askApi ? servedBy(services, files, true) : null;
  const service = chosen !== fallback ? chosen : null;
  const people = peopleIn(texts);
  return {
    block: { paths: [glob], service, count: files.length },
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

function flowPaths(repo: Repository, files: readonly string[]): { paths: string[]; files: string[] } {
  const yaml = files.filter((f) => FLOW.test(f));
  const reach = files.filter((f) => {
    if (!REACH.test(f)) return false;
    const text = readText(path.join(repo.root, f)) ?? '';
    return /\bexport\s+default\b/.test(text) && /\bsteps\s*:/.test(text);
  });
  const plain = reach.some((f) => path.posix.basename(f).startsWith('reach.'));
  const named = reach.some((f) => !path.posix.basename(f).startsWith('reach.'));
  const stem = plain && named ? '{reach,*.reach}' : plain ? 'reach' : '*.reach';
  return {
    paths: [
      ...(yaml.length ? [globOf(yaml, `*.flow.${either(extensionsOf(yaml, FLOW))}`)] : []),
      ...(reach.length ? [globOf(reach, `${stem}.${either(extensionsOf(reach, REACH))}`)] : []),
    ],
    files: [...yaml, ...reach],
  };
}

export function scenariosOf(
  repo: Repository,
  services: readonly Service[],
): { blocks: Blocks; findings: Finding[]; pieceDirs: string[] } {
  const of = (re: RegExp) => repo.files.filter((f) => re.test(f));
  const fallback = services.some((s) => s.name === 'api') ? 'api' : (services[0]?.name ?? null);
  const found = pieces(repo, of(PIECE));
  const findings = [...found.findings];
  const flows = flowPaths(repo, of(FLOW).concat(of(REACH)));
  let flowsBlock: Blocks['flows'] = null;
  if (flows.paths.length) {
    const chosen = servedBy(services, flows.files, false);
    const count = flows.files.length;
    flowsBlock = { paths: flows.paths, service: chosen !== fallback ? chosen : null, count };
    findings.push({
      kind: 'flows',
      from: flows.paths.join(', '),
      count,
      written: true,
      why: `${counted(count, 'flow file', 'flow files')}${chosen ? `, opening ${chosen}` : ''}`,
    });
  }
  const hurl = of(CALL);
  const call = hurl.length ? calls(repo, hurl, services, fallback) : null;
  if (call) findings.push(call.finding);
  const scenarioFiles = of(FILE_SCENARIO);
  const filesBlock = scenarioFiles.length
    ? { paths: [globOf(scenarioFiles, '*.rehearse.yaml')], count: scenarioFiles.length }
    : null;
  if (filesBlock)
    findings.push({
      kind: 'files',
      from: filesBlock.paths[0]!,
      count: filesBlock.count,
      written: true,
      why: counted(filesBlock.count, 'file scenario', 'file scenarios'),
    });
  for (const file of of(OPENAPI))
    findings.push({
      kind: 'openapi',
      from: file,
      written: false,
      why: "Rehearse compares calls written in Hurl, and doesn't read an OpenAPI description.",
      next: `Write a .hurl file beside the handlers, one call for each answer that matters: ${GUIDE}/guides/calls/`,
    });
  for (const file of of(PLAYWRIGHT))
    findings.push({
      kind: 'playwright',
      from: file,
      written: false,
      why: "Rehearse doesn't run Playwright tests: it compares flows, the steps a person takes, by accessible name.",
      next: `Write a *.flow.yaml for each path that matters: ${GUIDE}/guides/flows/. A future rehearse record will write one from a session you drive.`,
    });
  return {
    blocks: { pieces: found.block, flows: flowsBlock, calls: call?.block ?? null, files: filesBlock },
    findings,
    pieceDirs: found.dirs,
  };
}
