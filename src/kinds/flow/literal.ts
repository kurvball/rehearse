export class LiteralError extends Error {
  override name = 'LiteralError';
}

export function parseLiteral(code: string, start: number): { value: unknown; end: number } {
  let i = start;
  const space = () => {
    for (;;) {
      while (i < code.length && /\s/.test(code[i]!)) i += 1;
      if (code.startsWith('//', i)) i = code.indexOf('\n', i) < 0 ? code.length : code.indexOf('\n', i) + 1;
      else if (code.startsWith('/*', i))
        i = code.indexOf('*/', i) < 0 ? code.length : code.indexOf('*/', i) + 2;
      else return;
    }
  };
  const fail = (what: string): never => {
    const line = code.slice(0, i).split('\n').length;
    throw new LiteralError(`line ${line}: ${what}`);
  };
  const string = (): string => {
    const q = code[i]!;
    let out = '';
    i += 1;
    while (i < code.length && code[i] !== q) {
      if (code[i] === '\\') {
        const n = code[i + 1] ?? '';
        const hex =
          n === 'u'
            ? (/^u\{([0-9a-fA-F]+)\}/.exec(code.slice(i + 1)) ?? /^u([0-9a-fA-F]{4})/.exec(code.slice(i + 1)))
            : n === 'x'
              ? /^x([0-9a-fA-F]{2})/.exec(code.slice(i + 1))
              : null;
        if (hex) {
          out += String.fromCodePoint(parseInt(hex[1]!, 16));
          i += 1 + hex[0].length;
          continue;
        }
        out += n === 'n' ? '\n' : n === 't' ? '\t' : n === 'r' ? '\r' : n;
        i += 2;
        continue;
      }
      if (q === '`' && code.startsWith('${', i)) fail('a template with ${…} is code, not a literal');
      out += code[i];
      i += 1;
    }
    if (code[i] !== q) fail('a string is never closed');
    i += 1;
    return out;
  };
  const value = (): unknown => {
    space();
    const c = code[i];
    if (c === '{') {
      i += 1;
      const obj: Record<string, unknown> = {};
      for (;;) {
        space();
        if (code[i] === '}') {
          i += 1;
          return obj;
        }
        let key: string;
        if (code[i] === '"' || code[i] === "'") key = string();
        else {
          const m = /^[A-Za-z_$][\w$]*/.exec(code.slice(i));
          if (!m) return fail('an object key must be a name or a string');
          key = m[0];
          i += key.length;
        }
        space();
        if (code[i] !== ':')
          fail(`“${key}” needs a value after a colon (a shorthand is code, not a literal)`);
        i += 1;
        obj[key] = value();
        space();
        if (code[i] === ',') i += 1;
        else if (code[i] !== '}') fail('an object’s fields are separated by commas');
      }
    }
    if (c === '[') {
      i += 1;
      const arr: unknown[] = [];
      for (;;) {
        space();
        if (code[i] === ']') {
          i += 1;
          return arr;
        }
        arr.push(value());
        space();
        if (code[i] === ',') i += 1;
        else if (code[i] !== ']') fail('an array’s items are separated by commas');
      }
    }
    if (c === '"' || c === "'" || c === '`') return string();
    const word = /^(?:-?\d+(?:\.\d+)?(?:e[+-]?\d+)?|true|false|null)/.exec(code.slice(i));
    if (word) {
      i += word[0].length;
      return JSON.parse(word[0]) as unknown;
    }
    return fail('only strings, numbers, booleans, null, arrays and objects can be read');
  };
  const out = value();
  return { value: out, end: i };
}

const commentsBlankedInPlace = (code: string): string =>
  code
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`\\])(\/\/[^\n]*)/g, (_, a: string, c: string) => a + ' '.repeat(c.length));

function refuseCodeAfterTheObject(code: string, end: number): void {
  const rest = code.slice(end);
  if (!/^[\s)]*(?:(?:satisfies|as)\s+[\w$.<>[\], ]+?)?[\s)]*(?:;|\n|$)/.test(rest)) {
    const line = code.slice(0, end).split('\n').length;
    throw new LiteralError(`line ${line}: code follows the object, so it isn't plain data`);
  }
}

export function defaultExportOf(source: string): unknown {
  const code = commentsBlankedInPlace(source);
  const direct = /\bexport\s+default\s+/.exec(code);
  if (!direct) throw new LiteralError('it has no default export');
  let at = direct.index + direct[0].length;
  while (code[at] === '(') at += 1;
  if (code[at] === '{') {
    const read = parseLiteral(source, at);
    refuseCodeAfterTheObject(code, read.end);
    return read.value;
  }
  const name = /^[A-Za-z_$][\w$]*/.exec(code.slice(at))?.[0];
  if (!name) throw new LiteralError('its default export isn’t an object');
  const declared = new RegExp(
    `\\b(?:const|let|var)\\s+${name.replace(/\$/g, '\\$')}\\s*(?::[^=]+)?=\\s*`,
  ).exec(code);
  if (!declared) throw new LiteralError(`its default export ${name} isn’t declared in the file`);
  const read = parseLiteral(source, declared.index + declared[0].length);
  refuseCodeAfterTheObject(code, read.end);
  return read.value;
}
