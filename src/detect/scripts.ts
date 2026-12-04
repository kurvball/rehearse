export type Framework = 'vite' | 'next' | 'astro';

export type Read =
  | { as: 'framework'; framework: Framework; script: string; words: string[]; env: string[] }
  | { as: 'node'; script: string; entry: string | null; tool: string }
  | { as: 'tool' }
  | { as: 'others'; script: string; tool: string }
  | { as: 'unknown'; script: string; tool: string };

const SEGMENTS = /\s*(?:&&|\|\||;|&|\|)\s*/;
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

export function readScript(scripts: Readonly<Record<string, string>>, script: string, depth = 0): Read {
  const segments = (scripts[script] ?? '').split(SEGMENTS).filter(Boolean);
  const { words, env } = unwrap(wordsOf(segments.at(-1) ?? ''));
  const [tool = '', ...rest] = words;
  const first = rest[0];
  if (MANAGERS.has(tool)) {
    if (rest.some((w) => WORKSPACE_FLAGS.test(w)) || first === 'workspaces' || first === 'workspace')
      return { as: 'others', script, tool: words.join(' ') };
    const [named, after] = rest.filter((w) => !w.startsWith('-'));
    const target = named === 'run' || named === 'run-script' ? after : named;
    if (target && target !== script && target in scripts && depth < 3)
      return readScript(scripts, target, depth + 1);
    if (tool === 'bun' && target && FILE_LIKE.test(target))
      return { as: 'node', script, entry: target, tool };
    return { as: 'unknown', script, tool: words.join(' ') };
  }
  if (RUNS_OTHERS.has(tool)) return { as: 'others', script, tool };
  if (tool === 'vite') {
    if (first === 'build' || first === 'optimize') return { as: 'tool' };
    if (first === 'preview') return { as: 'unknown', script, tool: 'vite preview' };
    return { as: 'framework', framework: 'vite', script, words, env };
  }
  if (tool === 'webpack' && first === 'serve') return { as: 'unknown', script, tool: 'webpack serve' };
  if (tool === 'next' || tool === 'astro') {
    const dev = first === 'dev' || (tool === 'next' && (first === undefined || first.startsWith('-')));
    if (dev) return { as: 'framework', framework: tool, script, words, env };
    return first === 'build' || first === 'check' || first === 'sync'
      ? { as: 'tool' }
      : { as: 'unknown', script, tool: `${tool}${first ? ` ${first}` : ''}` };
  }
  if (NODE_RUNNERS.has(tool)) return { as: 'node', script, entry: entryOf(tool, rest), tool };
  if (NOT_SERVERS.has(tool) || tool === '') return { as: 'tool' };
  return { as: 'unknown', script, tool };
}

const PORT_FLAGS: Readonly<Record<Framework, readonly string[]>> = {
  vite: ['--port'],
  astro: ['--port'],
  next: ['-p', '--port'],
};

export const givesAPort = (framework: Framework, words: readonly string[]): boolean =>
  words.some((w) => PORT_FLAGS[framework].some((f) => w === f || w.startsWith(`${f}=`)));

export function withPort(framework: Framework, words: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i]!;
    const flag = PORT_FLAGS[framework].find((f) => word === f || word.startsWith(`${f}=`));
    if (!flag) out.push(word);
    else if (word === flag) {
      out.push(flag, '{{port}}');
      i += 1;
    } else out.push(`${flag}={{port}}`);
  }
  return out;
}

export const quoted = (word: string): string =>
  /^[\w@%+=:,./{}-]+$/.test(word) ? word : `'${word.replace(/'/g, `'\\''`)}'`;
