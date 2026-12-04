import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { RehearseError } from '../errors.ts';
import { gitOr, type Tree } from '../git/index.ts';
import type { Announced } from './announce.ts';

export interface ChangesetAnnounced extends Announced {
  file: string;
  line: number;
}

const CHANGESETS = '.changeset';
const NOT_A_CHANGESET = new Set(['README.md']);
const FENCE = /^(`{3,}|~{3,})\s*([^\s`~]*)/;
const TARGET = /^([a-z][a-z0-9-]*):\s*(.*)$/;
const OWN_WHY = /^(.*?)\s+—(?:\s+(.*))?$/;

const treeOf = (side: string | Tree): Tree => (typeof side === 'string' ? { folder: side } : side);
const isAChangeset = (name: string): boolean => name.endsWith('.md') && !NOT_A_CHANGESET.has(name);

function namesIn(tree: Tree): string[] {
  if ('folder' in tree) {
    const folder = path.join(tree.folder, CHANGESETS);
    return existsSync(folder) ? readdirSync(folder) : [];
  }
  const listed = gitOr(tree.repo, ['ls-tree', '--name-only', tree.commit, `${CHANGESETS}/`]) ?? '';
  return listed
    .split('\n')
    .filter(Boolean)
    .map((file) => path.posix.basename(file));
}

const changesetsIn = (tree: Tree): Set<string> => new Set(namesIn(tree).filter(isAChangeset));

function textIn(tree: Tree, file: string): string {
  if ('folder' in tree) return readFileSync(path.join(tree.folder, file), 'utf8');
  return gitOr(tree.repo, ['show', `${tree.commit}:${file}`]) ?? '';
}

export function addedChangesets(base: string | Tree, head: string | Tree): string[] {
  const onBase = changesetsIn(treeOf(base));
  return [...changesetsIn(treeOf(head))]
    .filter((name) => !onBase.has(name))
    .sort()
    .map((name) => `${CHANGESETS}/${name}`);
}

function bodyStart(lines: readonly string[]): number {
  if (lines[0]?.trim() !== '---') return 0;
  const end = lines.findIndex((line, i) => i > 0 && line.trim() === '---');
  return end === -1 ? lines.length : end + 1;
}

function closes(line: string, fence: string): boolean {
  return line.startsWith(fence) && new RegExp(`^\\${fence[0]}+$`).test(line);
}

interface Block {
  announce: boolean;
  lines: { text: string; line: number }[];
}

function proseAndBlocks(lines: readonly string[], from: number): { prose: string[]; blocks: Block[] } {
  const prose: string[] = [];
  const blocks: Block[] = [];
  let open: { fence: string; block: Block } | null = null;
  for (let i = from; i < lines.length; i += 1) {
    const text = lines[i]!.trim();
    if (open) {
      if (closes(text, open.fence)) open = null;
      else open.block.lines.push({ text, line: i + 1 });
      continue;
    }
    const fence = FENCE.exec(text);
    if (fence) {
      open = { fence: fence[1]!, block: { announce: fence[2] === 'announce', lines: [] } };
      blocks.push(open.block);
      continue;
    }
    prose.push(text);
  }
  return { prose, blocks };
}

function summaryOf(prose: readonly string[]): string {
  const first = prose.findIndex((line) => line !== '');
  if (first === -1) return '';
  const end = prose.findIndex((line, i) => i > first && line === '');
  return prose
    .slice(first, end === -1 ? undefined : end)
    .join(' ')
    .trim();
}

export function announcedIn(text: string, file: string): ChangesetAnnounced[] {
  const lines = text.split(/\r?\n/);
  const { prose, blocks } = proseAndBlocks(lines, bodyStart(lines));
  const summary = summaryOf(prose);
  const refuse = (line: number, says: string) =>
    new RehearseError('announce', `${file}:${line}: ${says}`, { file, line });
  const announced: ChangesetAnnounced[] = [];
  for (const { text: entry, line } of blocks.filter((b) => b.announce).flatMap((b) => b.lines)) {
    if (entry === '' || entry.startsWith('#')) continue;
    const target = TARGET.exec(entry);
    if (!target)
      throw refuse(
        line,
        `Rehearse can't read “${entry}”: write each line as <tool>: <target>, such as rehearse: <scenario>.`,
      );
    if (target[1] !== 'rehearse') continue;
    const own = OWN_WHY.exec(target[2]!);
    const scenario = (own ? own[1]! : target[2]!).trim();
    const why = own?.[2]?.trim() || summary;
    if (!scenario) throw refuse(line, 'The line names no scenario after rehearse:.');
    if (!why)
      throw refuse(
        line,
        `The line announces ${scenario} with no why: give the changeset a summary, or end the line with — and why.`,
      );
    announced.push({ scenario, why, file, line });
  }
  return announced;
}

export function announcedByChangesets(base: string | Tree, head: string | Tree): ChangesetAnnounced[] {
  return addedChangesets(base, head).flatMap((file) => announcedIn(textIn(treeOf(head), file), file));
}
