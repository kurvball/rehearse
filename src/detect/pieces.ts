import path from 'node:path';
import { counted, GUIDE, type Finding } from './finding.ts';
import { and, either, extensionsOf, globOf } from './globs.ts';
import { declares, isFile, joined, type Repository } from './repository.ts';

export interface PiecesBlock {
  paths: string[];
  preview: string | null;
  previewFile: string | null;
  count: number;
}

export const PIECE = /\.stories\.(tsx|jsx|ts|js)$/;
const PREVIEWS = ['tsx', 'ts', 'jsx', 'js', 'mjs', 'mts'].map((ext) => `.storybook/preview.${ext}`);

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

const named = (dir: string): string => dir || 'the root package';

interface Preview {
  shared: { preview: string; file: string } | null;
  finding: Finding | null;
}

function previewFor(repo: Repository, dirs: readonly string[]): Preview {
  const found = dirs.map((dir) => ({ dir, file: previewOf(repo, dir) }));
  const paths = new Set(found.map((f) => (f.file ? path.posix.relative(f.dir || '.', f.file) : null)));
  const shared = paths.size === 1 ? [...paths][0]! : null;
  if (shared !== null)
    return {
      shared: {
        preview: shared,
        file: found.length === 1 ? found[0]!.file! : `${shared} in each story package`,
      },
      finding: null,
    };
  const having = found.filter((f) => f.file);
  if (having.length === 0) return { shared: null, finding: null };
  const lacking = found.filter((f) => !f.file).map((f) => named(f.dir));
  const has = (n: number) => (n === 1 ? 'has' : 'have');
  return {
    shared: null,
    finding: {
      kind: 'preview',
      from: having.map((f) => f.file).join(', '),
      written: false,
      why: lacking.length
        ? `${and(having.map((f) => named(f.dir)))} ${has(having.length)} a Storybook preview and ${and(lacking)} ${has(lacking.length)} none, but one preview path serves the pieces of every package.`
        : 'The story packages keep their Storybook previews at different paths, but one preview path serves the pieces of every package.',
      next: 'Give each story package its preview at the same path, then add it under pieces as preview.',
    },
  };
}

export function piecesOf(
  repo: Repository,
  stories: readonly string[],
): { block: PiecesBlock | null; findings: Finding[]; dirs: string[] } {
  const findings: Finding[] = [];
  const written: { dir: string; glob: string; count: number }[] = [];
  for (const group of pieceGroups(repo, stories)) {
    const glob = globOf(group.files, `*.stories.${either(extensionsOf(group.files, PIECE))}`);
    if (group.missing.length === 0) {
      written.push({ dir: group.dir, glob, count: group.files.length });
      continue;
    }
    findings.push({
      kind: 'pieces',
      from: glob,
      count: group.files.length,
      written: false,
      why: `${counted(group.files.length, 'story file', 'story files')} in ${named(group.dir)}, which has no ${group.missing.join(' or ')}: Rehearse renders pieces with their package's own Vite and React.`,
      next: `Add ${group.missing.join(' and ')} to its devDependencies, then add a pieces block: ${GUIDE}/guides/pieces/`,
    });
  }
  const dirs = written.map((w) => w.dir);
  const { shared, finding } = previewFor(repo, dirs);
  for (const w of written)
    findings.push({
      kind: 'pieces',
      from: w.glob,
      count: w.count,
      written: true,
      why: `${counted(w.count, 'story file', 'story files')}, rendered with the Vite and React of ${named(w.dir)}${shared ? ', with the preview' : ''}`,
    });
  if (finding) findings.push(finding);
  return {
    block: written.length
      ? {
          paths: written.map((w) => w.glob),
          preview: shared?.preview ?? null,
          previewFile: shared?.file ?? null,
          count: written.reduce((n, w) => n + w.count, 0),
        }
      : null,
    findings,
    dirs,
  };
}
