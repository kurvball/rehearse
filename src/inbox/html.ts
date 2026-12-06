const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  laquo: '«',
  raquo: '»',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  bull: '•',
  middot: '·',
  copy: '©',
  reg: '®',
  trade: '™',
  euro: '€',
  pound: '£',
  times: '×',
  deg: '°',
};

const isCharacter = (code: number): boolean =>
  Number.isFinite(code) && code > 0 && code < 0x110000 && (code < 0xd800 || code > 0xdfff);

export const withEntitiesDecoded = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (asWritten, name: string) => {
    if (name.startsWith('#')) {
      const code = name[1]?.toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return isCharacter(code) ? String.fromCodePoint(code) : asWritten;
    }
    const key = name.toLowerCase();
    return Object.hasOwn(ENTITIES, key) ? (ENTITIES[key] ?? asWritten) : asWritten;
  });

const UNREAD = new Set(['script', 'style', 'head', 'title', 'template', 'noscript']);
const ON_ITS_OWN_LINE = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'br',
  'dd',
  'div',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'li',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'tbody',
  'tfoot',
  'thead',
  'tr',
  'ul',
]);
const BETWEEN_CELLS = new Set(['td', 'th']);
const STARTS_A_TAG = /[A-Za-z/!?]/;
const SPACE = /\s/;
const ENDS_A_NAME = /[\s/>]/;

function endOfTag(html: string, at: number): number {
  let quote: string | null = null;
  let afterEquals = false;
  for (let i = at + 1; i < html.length; i++) {
    const char = html[i] ?? '';
    if (quote !== null) {
      if (char === quote) quote = null;
    } else if (char === '>') return i + 1;
    else if ((char === '"' || char === "'") && afterEquals) quote = char;
    else if (char === '=') afterEquals = true;
    else if (!SPACE.test(char)) afterEquals = false;
  }
  return -1;
}

function closingTagOf(html: string, name: string, from: number): number {
  for (let i = html.indexOf('</', from); i !== -1; i = html.indexOf('</', i + 2)) {
    const named = html.slice(i + 2, i + 2 + name.length).toLowerCase() === name;
    if (named && ENDS_A_NAME.test(html[i + 2 + name.length] ?? '>')) return i;
  }
  return -1;
}

function tidied(text: string): string {
  const lines: string[] = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '' && (lines.length === 0 || lines.at(-1) === '')) continue;
    lines.push(trimmed);
  }
  while (lines.at(-1) === '') lines.pop();
  return lines.join('\n');
}

export function textOfHtml(html: string): string {
  const pieces: string[] = [];
  const asText = (from: number, to: number) => pieces.push(html.slice(from, to).replace(/\s+/g, ' '));
  let at = 0;
  while (at < html.length) {
    const open = html.indexOf('<', at);
    if (open === -1) {
      asText(at, html.length);
      break;
    }
    asText(at, open);
    if (html.startsWith('<!--', open)) {
      const end = html.indexOf('-->', open + 4);
      if (end === -1) break;
      at = end + 3;
      continue;
    }
    if (!STARTS_A_TAG.test(html[open + 1] ?? '')) {
      pieces.push('<');
      at = open + 1;
      continue;
    }
    const end = endOfTag(html, open);
    if (end === -1) {
      asText(open, html.length);
      break;
    }
    const inside = html.slice(open + 1, end - 1);
    const closing = inside.startsWith('/');
    const name = /^\/?\s*([A-Za-z][A-Za-z0-9-]*)/.exec(inside)?.[1]?.toLowerCase() ?? '';
    at = end;
    if (!closing && UNREAD.has(name)) {
      const closer = closingTagOf(html, name, end);
      const after = closer === -1 ? -1 : html.indexOf('>', closer);
      if (after === -1) break;
      at = after + 1;
    } else if (ON_ITS_OWN_LINE.has(name)) pieces.push('\n');
    else if (closing && BETWEEN_CELLS.has(name)) pieces.push(' ');
  }
  return tidied(withEntitiesDecoded(pieces.join('')));
}
