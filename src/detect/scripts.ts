export type Framework = 'vite' | 'next' | 'astro';

export type Read =
  | { as: 'framework'; framework: Framework; script: string; words: string[] }
  | { as: 'node'; script: string; entry: string | null; tool: string }
  | { as: 'tool' }
  | { as: 'others'; script: string; tool: string }
  | { as: 'unknown'; script: string; tool: string }
  | { as: 'fixed'; script: string; port: string }
  | { as: 'together'; script: string; how: '&' | '|' }
  | { as: 'handover'; script: string; via: string };
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const MANAGERS = new Set(['npm', 'pnpm', 'yarn', 'bun']);
const RUNS_OTHERS = new Set([
  'turbo',
  'nx',
  'lerna',
  'concurrently',
  'npm-run-all',
  'npm-run-all2',
  'run-p',
  'run-s',
  'wireit',
  'ultra',
]);
const WORKSPACE_FLAGS =
  /^(?:-r|--recursive|-F|--filter(?:=.*)?|-w|--workspace(?:=.*)?|--workspaces|-ws|--parallel)$/;
const NOT_SERVERS = new Set([
  'tsc',
  'tsup',
  'rollup',
  'esbuild',
  'webpack',
  'babel',
  'swc',
  'unbuild',
  'storybook',
  'start-storybook',
  'build-storybook',
  'vitest',
  'jest',
  'mocha',
  'eslint',
  'oxlint',
  'prettier',
  'tailwindcss',
  'postcss',
  'sass',
  'chokidar',
]);
const NODE_RUNNERS = new Set(['node', 'tsx', 'ts-node', 'ts-node-dev', 'nodemon', 'node-dev', 'bun']);
const TAKES_A_VALUE = new Set([
  '-r',
  '--require',
  '--import',
  '--loader',
  '--experimental-loader',
  '-C',
  '--conditions',
  '--env-file',
  '--watch-path',
  '--tsconfig',
  '-P',
  '--project',
  '--compiler',
  '-O',
  '--compiler-options',
  '--title',
]);
const NODEMON_TAKES_A_VALUE = new Set([
  '-w',
  '--watch',
  '-e',
  '--ext',
  '-i',
  '--ignore',
  '-x',
  '--exec',
  '--delay',
  '-d',
  '--signal',
  '-s',
]);
export const FILE_LIKE = /\.(?:[cm]?[jt]s|tsx|jsx)$/;

export function wordsOf(segment: string): string[] {
  const words: string[] = [];
  const word = /"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g;
  for (let m = word.exec(segment); m; m = word.exec(segment)) words.push(m[1] ?? m[2] ?? m[3]!);
  return words;
}

export function unwrap(words: readonly string[]): { words: string[]; env: string[] } {
  const env: string[] = [];
  let i = 0;
  for (;;) {
    while (i < words.length && ASSIGNMENT.test(words[i]!)) env.push(words[i++]!);
    const word = words[i];
    if (
      word === 'cross-env' ||
      word === 'cross-env-shell' ||
      word === 'npx' ||
      word === 'pnpx' ||
      word === 'bunx'
    ) {
      i += 1;
      while (i < words.length && words[i]!.startsWith('-')) i += 1;
      continue;
    }
    if (word === 'dotenv' || word === 'env-cmd') {
      const end = words.indexOf('--', i);
      if (end !== -1) i = end + 1;
      else for (i += 1; i < words.length && words[i]!.startsWith('-');) i += 2;
      continue;
    }
    if (word !== undefined && MANAGERS.has(word) && words[i + 1] === 'exec') {
      i += words[i + 2] === '--' ? 3 : 2;
      continue;
    }
    return { words: words.slice(i), env };
  }
}

function entryOf(tool: string, rest: readonly string[]): string | null {
  const valued = tool === 'nodemon' ? NODEMON_TAKES_A_VALUE : TAKES_A_VALUE;
  for (let i = 0; i < rest.length; i += 1) {
    const word = rest[i]!;
    if (word.startsWith('-')) {
      if (valued.has(word)) i += 1;
      continue;
    }
    if ((tool === 'tsx' && word === 'watch') || (tool === 'bun' && word === 'run')) continue;
    return word;
  }
  return null;
}

export function segmentsOf(text: string): { segments: string[]; together: '&' | '|' | null } {
  const segments: string[] = [];
  let current = '';
  let quote: string | null = null;
  let together: '&' | '|' | null = null;
  const cut = () => {
    segments.push(current.trim());
    current = '';
  };
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i]!;
    if (c === '\\' && quote !== "'" && i + 1 < text.length) {
      current += c + text[(i += 1)]!;
      continue;
    }
    if (quote) {
      if (c === quote) quote = null;
      current += c;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      current += c;
    } else if (text.startsWith('&&', i) || text.startsWith('||', i)) {
      cut();
      i += 1;
    } else if (c === ';') cut();
    else if (c === '&' && text[i - 1] !== '>' && text[i + 1] !== '>') {
      together ??= '&';
      cut();
    } else if (c === '|') {
      together ??= '|';
      cut();
    } else current += c;
  }
  cut();
  return { segments: segments.filter(Boolean), together };
}

const PORT_FLAGS: Readonly<Record<Framework, readonly string[]>> = {
  vite: ['--port'],
  astro: ['--port'],
  next: ['-p', '--port'],
};

function portIn(framework: Framework, words: readonly string[]): string | null {
  const at = words.findIndex((w) => PORT_FLAGS[framework].some((f) => w === f || w.startsWith(`${f}=`)));
  if (at === -1) return null;
  return words[at]!.includes('=') ? words[at]! : `${words[at]} ${words[at + 1] ?? ''}`.trim();
}

function readFrom(
  scripts: Readonly<Record<string, string>>,
  script: string,
  top: string,
  depth: number,
): Read {
  const { segments, together } = segmentsOf(scripts[script] ?? '');
  if (together) return { as: 'together', script: top, how: together };
  const { words, env } = unwrap(wordsOf(segments.at(-1) ?? ''));
  const [tool = '', ...rest] = words;
  const first = rest[0];
  if (MANAGERS.has(tool)) {
    if (rest.some((w) => WORKSPACE_FLAGS.test(w)) || first === 'workspaces' || first === 'workspace')
      return { as: 'others', script: top, tool: words.join(' ') };
    const [named, after] = rest.filter((w) => !w.startsWith('-'));
    const target = named === 'run' || named === 'run-script' ? after : named;
    if (target && target !== script && target in scripts && depth < 3)
      return tool === 'npm' && !rest.includes('--')
        ? { as: 'handover', script: top, via: words.join(' ') }
        : readFrom(scripts, target, top, depth + 1);
    if (tool === 'bun' && target && FILE_LIKE.test(target))
      return { as: 'node', script: top, entry: target, tool };
    return { as: 'unknown', script: top, tool: words.join(' ') };
  }
  if (RUNS_OTHERS.has(tool)) return { as: 'others', script: top, tool };
  const framework: Framework | null =
    tool === 'vite' && first !== 'build' && first !== 'optimize' && first !== 'preview'
      ? 'vite'
      : (tool === 'next' && (first === 'dev' || first === undefined || first.startsWith('-'))) ||
          (tool === 'astro' && first === 'dev')
        ? tool
        : null;
  if (framework) {
    const port = portIn(framework, words);
    return port ? { as: 'fixed', script: top, port } : { as: 'framework', framework, script: top, words };
  }
  if (tool === 'vite' && first === 'preview') return { as: 'unknown', script: top, tool: 'vite preview' };
  if (tool === 'webpack' && first === 'serve') return { as: 'unknown', script: top, tool: 'webpack serve' };
  if ((tool === 'next' || tool === 'astro') && first !== 'build' && first !== 'check' && first !== 'sync')
    return { as: 'unknown', script: top, tool: `${tool}${first ? ` ${first}` : ''}` };
  if (NODE_RUNNERS.has(tool)) {
    const port = env.find((e) => e.startsWith('PORT='));
    return port
      ? { as: 'fixed', script: top, port }
      : { as: 'node', script: top, entry: entryOf(tool, rest), tool };
  }
  if (NOT_SERVERS.has(tool) || tool === '' || tool === 'vite' || tool === 'next' || tool === 'astro')
    return { as: 'tool' };
  return { as: 'unknown', script: top, tool };
}

export const readScript = (scripts: Readonly<Record<string, string>>, script: string): Read =>
  readFrom(scripts, script, script, 0);

export const quoted = (word: string): string =>
  /^[\w@%+=:./-]+$/.test(word) ? word : `'${word.replace(/'/g, `'\\''`)}'`;
