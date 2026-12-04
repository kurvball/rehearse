export const PIECE_FILE = /\.stories\.(tsx|jsx|ts|js)$/;

export const sanitize = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[ ’–—―′¿'`~!@#$%^&*()_|+\-=?;:'",.<>{}[\]\\/]/gi, '-')
    .replace(/-+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '');

export function toId(title: string, name: string): string {
  const kind = sanitize(title);
  const story = sanitize(name);
  if (kind === '') throw new Error(`The title "${title}" gives an empty id.`);
  if (story === '') throw new Error(`The story "${name}" gives an empty id.`);
  return `${kind}--${story}`;
}

export const storyNameFromExport = (key: string): string =>
  key
    .replace(/_/g, ' ')
    .replace(/-/g, ' ')
    .replace(/\./g, ' ')
    .replace(/([^\n])([A-Z])([a-z])/g, (_, a: string, b: string, c: string) => `${a} ${b}${c}`)
    .replace(/([a-z])([A-Z])/g, (_, a: string, b: string) => `${a} ${b}`)
    .replace(/([a-z])([0-9])/gi, (_, a: string, b: string) => `${a} ${b}`)
    .replace(/([0-9])([a-z])/gi, (_, a: string, b: string) => `${a} ${b}`)
    .replace(/(\s|^)(\w)/g, (_, a: string, b: string) => `${a}${b.toUpperCase()}`)
    .replace(/ +/g, ' ')
    .trim();

export const storyExports = (names: readonly string[]): string[] =>
  names.filter((name, i) => name !== 'default' && !name.startsWith('__') && names.indexOf(name) === i);

export function titleFromPath(relative: string): string {
  const parts = relative
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^src\//, '')
    .replace(PIECE_FILE, '')
    .split('/')
    .filter(Boolean);
  const last = parts.at(-1);
  const before = parts.at(-2);
  if (parts.length > 1 && last !== undefined) {
    if (last === 'index' || (before !== undefined && last.toLowerCase() === before.toLowerCase()))
      parts.pop();
  }
  return parts.join('/');
}

const IDENT = /[A-Za-z_$][\w$]*/y;

function skipSpace(code: string, i: number): number {
  for (;;) {
    while (i < code.length && /\s/.test(code[i] ?? '')) i += 1;
    if (code.startsWith('//', i)) {
      const end = code.indexOf('\n', i);
      i = end < 0 ? code.length : end + 1;
    } else if (code.startsWith('/*', i)) {
      const end = code.indexOf('*/', i + 2);
      i = end < 0 ? code.length : end + 2;
    } else return i;
  }
}

function skipQuoted(code: string, i: number): number {
  const open = code[i];
  if (open === '"' || open === "'" || open === '`') {
    let j = i + 1;
    while (j < code.length && code[j] !== open) j += code[j] === '\\' ? 2 : 1;
    return j + 1;
  }
  return i;
}

function stringAt(code: string, i: number): string | null {
  const open = code[i];
  if (open !== '"' && open !== "'" && open !== '`') return null;
  let out = '';
  let j = i + 1;
  while (j < code.length && code[j] !== open) {
    if (code[j] === '\\') {
      const next = code[j + 1] ?? '';
      out += next === 'n' ? '\n' : next === 't' ? '\t' : next;
      j += 2;
    } else {
      if (open === '`' && code.startsWith('${', j)) return null;
      out += code[j];
      j += 1;
    }
  }
  return j < code.length ? out : null;
}

export function propertyString(code: string, start: number, key: string): string | null {
  if (code[start] !== '{') return null;
  let depth = 0;
  let expectKey = true;
  for (let i = start; i < code.length;) {
    const skipped = skipQuoted(code, i);
    if (skipped !== i) {
      if (depth === 1 && expectKey) {
        const quoted = stringAt(code, i);
        const after = skipSpace(code, skipped);
        if (quoted === key && code[after] === ':') return stringAt(code, skipSpace(code, after + 1));
      }
      expectKey = false;
      i = skipped;
      continue;
    }
    const c = code[i] ?? '';
    if (c === '{' || c === '[' || c === '(') {
      depth += 1;
      expectKey = depth === 1;
      i += 1;
      continue;
    }
    if (c === '}' || c === ']' || c === ')') {
      depth -= 1;
      if (depth === 0) return null;
      i += 1;
      continue;
    }
    if (c === ',') {
      expectKey = depth === 1;
      i += 1;
      continue;
    }
    if (depth === 1 && expectKey) {
      IDENT.lastIndex = i;
      const word = IDENT.exec(code);
      if (word) {
        const after = skipSpace(code, i + word[0].length);
        if (word[0] === key && code[after] === ':') return stringAt(code, skipSpace(code, after + 1));
        i += word[0].length;
        expectKey = false;
        continue;
      }
    }
    if (!/\s/.test(c)) expectKey = false;
    i += 1;
  }
  return null;
}

function objectOf(code: string, name: string): number | null {
  const declared = new RegExp(
    `\\b(?:const|let|var)\\s+${name.replace(/\$/g, '\\$')}\\s*(?::[^=]*)?=\\s*`,
    'g',
  );
  const found = declared.exec(code);
  if (!found) return null;
  let i = found.index + found[0].length;
  while (code[i] === '(') i = skipSpace(code, i + 1);
  return code[i] === '{' ? i : null;
}

export function metaTitle(code: string): string | null {
  const direct = /\bexport\s+default\s+/g.exec(code);
  if (direct) {
    let i = skipSpace(code, direct.index + direct[0].length);
    while (code[i] === '(') i = skipSpace(code, i + 1);
    if (code[i] === '{') return propertyString(code, i, 'title');
    IDENT.lastIndex = i;
    const name = IDENT.exec(code)?.[0];
    if (name) {
      const at = objectOf(code, name);
      return at === null ? null : propertyString(code, at, 'title');
    }
    return null;
  }
  const renamed = /\bexport\s*\{[^}]*?\b([A-Za-z_$][\w$]*)\s+as\s+default\b/.exec(code);
  if (renamed?.[1]) {
    const at = objectOf(code, renamed[1]);
    return at === null ? null : propertyString(code, at, 'title');
  }
  return null;
}

const uncommented = (code: string): string =>
  code.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1');

export function storyExportsOf(code: string): string[] {
  const text = uncommented(code);
  const names: string[] = [];
  for (const m of text.matchAll(/\bexport\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g)) {
    names.push(m[1]!);
    const statement = statementAt(text, m.index);
    for (const more of topLevelDeclarators(statement)) names.push(more);
  }
  for (const m of text.matchAll(/\bexport\s+(?:async\s+function\*?|function\*?|class)\s+([A-Za-z_$][\w$]*)/g))
    names.push(m[1]!);
  for (const m of text.matchAll(/\bexport\s*\{([^}]*)\}/g))
    for (const part of m[1]!.split(',')) {
      const entry = part.trim();
      if (!entry || /^type\s/.test(entry)) continue;
      const [orig, alias] = entry.split(/\s+as\s+/);
      const name = (alias ?? orig ?? '').trim();
      if (name && name !== 'default') names.push(name);
    }
  const unique = [...new Set(names)].filter((n) => n !== 'default' && !n.startsWith('__'));
  return storiesOnly(unique, text);
}

function topLevelDeclarators(statement: string): string[] {
  const out: string[] = [];
  let depth = 0;
  for (let i = 0; i < statement.length; i += 1) {
    const c = statement[i]!;
    if (c === '"' || c === "'" || c === '`') {
      for (i += 1; i < statement.length && statement[i] !== c; i += statement[i] === '\\' ? 2 : 1);
      continue;
    }
    if ('([{'.includes(c)) depth += 1;
    else if (')]}'.includes(c)) depth -= 1;
    else if (c === ',' && depth === 0) {
      const next = /^\s*([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=/.exec(statement.slice(i + 1));
      if (next) out.push(next[1]!);
    }
  }
  return out;
}

function storiesOnly(names: string[], code: string): string[] {
  const rule = (key: string): ((n: string) => boolean) | null => {
    const m = new RegExp(`\\b${key}\\s*:\\s*(\\[[^\\]]*\\]|\\/(?:\\\\.|[^/\\n])+\\/[a-z]*)`).exec(code);
    if (!m) return null;
    const v = m[1]!;
    if (v.startsWith('[')) {
      const listed = [...v.matchAll(/['"`]([^'"`]+)['"`]/g)].map((x) => x[1]!);
      return (n) => listed.includes(n);
    }
    const end = v.lastIndexOf('/');
    try {
      const re = new RegExp(v.slice(1, end), v.slice(end + 1));
      return (n) => re.test(n);
    } catch {
      return null;
    }
  };
  const include = rule('includeStories');
  const exclude = rule('excludeStories');
  return names.filter((n) => (!include || include(n)) && !(exclude && exclude(n)));
}

export function statementAt(code: string, index: number): string {
  let depth = 0;
  let last = '';
  for (let i = index; i < code.length; i += 1) {
    const c = code[i]!;
    if (
      (c === '"' || c === "'" || c === '`') &&
      (!/[\w)\]]/.test(last) ||
        /\b(?:return|case|typeof|in|of|yield|await|void|else)$/.test(
          code.slice(Math.max(index, i - 8), i).trimEnd(),
        ))
    ) {
      for (i += 1; i < code.length && code[i] !== c; i += code[i] === '\\' ? 2 : 1);
      last = c;
      continue;
    }
    if (code.startsWith('//', i)) {
      i = code.indexOf('\n', i);
      if (i < 0) return code.slice(index);
      i -= 1;
      continue;
    }
    if (code.startsWith('/*', i)) {
      i = code.indexOf('*/', i + 2) + 1;
      if (i <= 0) return code.slice(index);
      continue;
    }
    if (c === '/' && /^$|[=(,:;!&|?{}[\]+\-*%~^]/.test(last)) {
      let inClass = false;
      for (i += 1; i < code.length && code[i] !== '\n'; i += 1) {
        if (code[i] === '\\') i += 1;
        else if (code[i] === '[') inClass = true;
        else if (code[i] === ']') inClass = false;
        else if (code[i] === '/' && !inClass) break;
      }
      last = 'a';
      continue;
    }
    if ('([{'.includes(c)) depth += 1;
    else if (')]}'.includes(c)) depth -= 1;
    else if (depth === 0 && c === ';') return code.slice(index, i + 1);
    else if (depth === 0 && c === '\n' && /^[A-Za-z@]/.test(code.slice(i + 1, i + 2)))
      return code.slice(index, i);
    if (!/\s/.test(c)) last = c;
  }
  return code.slice(index);
}
