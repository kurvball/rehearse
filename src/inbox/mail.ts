export interface Read {
  from: string | null;
  subject: string | null;
  text: string | null;
  html: boolean;
  links: string[];
}

interface Part {
  headers: Map<string, string>;
  body: Buffer;
}

function decoded(bytes: Buffer, charset: string | undefined): string {
  try {
    return new TextDecoder(charset ?? 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

const ENCODED_WORD = /=\?([^?*]+)(?:\*[^?]*)?\?([BbQq])\?([^?]*)\?=/g;

function fromQuotedPrintable(text: string, inAHeader: boolean): Buffer {
  const bytes: number[] = [];
  const source = (inAHeader ? text.replace(/_/g, ' ') : text).replace(/=\r?\n/g, '');
  for (let i = 0; i < source.length; i++) {
    const hex = source[i] === '=' ? source.slice(i + 1, i + 3) : '';
    if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
      bytes.push(parseInt(hex, 16));
      i += 2;
    } else {
      const code = source.charCodeAt(i);
      if (code < 0x100) bytes.push(code);
      else bytes.push(...Buffer.from(source[i]!, 'utf8'));
    }
  }
  return Buffer.from(bytes);
}

interface Run {
  charset: string;
  bytes: Buffer[];
}

const runText = (run: Run | null): string =>
  run === null ? '' : decoded(Buffer.concat(run.bytes), run.charset);

export function headerText(value: string): string {
  let out = '';
  let at = 0;
  let run: Run | null = null;
  for (const word of value.matchAll(ENCODED_WORD)) {
    const between = value.slice(at, word.index);
    const charset = (word[1] ?? 'utf-8').toLowerCase();
    const text = word[3] ?? '';
    const bytes =
      word[2]?.toUpperCase() === 'B' ? Buffer.from(text, 'base64') : fromQuotedPrintable(text, true);
    const onlySpace = /^\s*$/.test(between);
    if (run !== null && onlySpace && run.charset === charset) run.bytes.push(bytes);
    else {
      out += runText(run);
      if (run === null || !onlySpace) out += between;
      run = { charset, bytes: [bytes] };
    }
    at = word.index + word[0].length;
  }
  return out + runText(run) + value.slice(at);
}

function partOf(raw: Buffer): Part {
  const text = raw.toString('latin1');
  const split = /\r?\n\r?\n/.exec(text);
  const head = split ? text.slice(0, split.index) : text;
  const body = split ? raw.subarray(split.index + split[0].length) : Buffer.alloc(0);
  const headers = new Map<string, string>();
  for (const line of head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon > 0) {
      const name = line.slice(0, colon).trim().toLowerCase();
      if (!headers.has(name))
        headers.set(name, Buffer.from(line.slice(colon + 1).trim(), 'latin1').toString('utf8'));
    }
  }
  return { headers, body };
}

function parameterOf(header: string, name: string): string | undefined {
  const found = new RegExp(`;\\s*${name}\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, 'i').exec(header);
  return found?.[1] ?? found?.[2];
}

function bodyOf(part: Part): string {
  const encoding = (part.headers.get('content-transfer-encoding') ?? '').toLowerCase();
  const charset = parameterOf(part.headers.get('content-type') ?? '', 'charset');
  const raw = part.body.toString('latin1');
  const bytes =
    encoding === 'base64'
      ? Buffer.from(raw.replace(/\s+/g, ''), 'base64')
      : encoding === 'quoted-printable'
        ? fromQuotedPrintable(raw, false)
        : part.body;
  return decoded(bytes, charset);
}

const literalPattern = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function leaves(part: Part, depth = 0): Part[] {
  const type = part.headers.get('content-type') ?? 'text/plain';
  const boundary = parameterOf(type, 'boundary');
  if (!/^multipart\//i.test(type) || !boundary || depth > 8) return [part];
  const text = `\r\n${part.body.toString('latin1')}`;
  const delimiter = new RegExp(`\\r?\\n--${literalPattern(boundary)}`);
  const found: Part[] = [];
  for (const piece of text.split(delimiter).slice(1)) {
    if (piece.startsWith('--')) break;
    const content = piece.replace(/^[^\n]*\n/, '');
    found.push(...leaves(partOf(Buffer.from(content, 'latin1')), depth + 1));
  }
  return found;
}

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

const withoutEntities = (text: string): string =>
  text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (asWritten, name: string) => {
    if (name.startsWith('#')) {
      const code = name[1]?.toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : asWritten;
    }
    return ENTITIES[name.toLowerCase()] ?? asWritten;
  });

export const textOfHtml = (html: string): string =>
  withoutEntities(
    html
      .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const LINK_IN_TEXT = /https?:\/\/[^\s<>"]+/gi;
const LINK_IN_HTML = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;

const count = (text: string, char: string): number => text.split(char).length - 1;

function withoutTrailingPunctuation(link: string): string {
  let trimmed = link;
  for (;;) {
    const last = trimmed.at(-1) ?? '';
    const unbalanced =
      (last === ')' && count(trimmed, ')') > count(trimmed, '(')) ||
      (last === ']' && count(trimmed, ']') > count(trimmed, '['));
    if (!unbalanced && !/[.,;:!?'*]/.test(last)) return trimmed;
    trimmed = trimmed.slice(0, -1);
  }
}

const linksInText = (text: string): string[] =>
  [...text.matchAll(LINK_IN_TEXT)].map((m) => withoutTrailingPunctuation(m[0]));

const isAttachment = (part: Part): boolean =>
  /^\s*attachment/i.test(part.headers.get('content-disposition') ?? '');

export function readMail(raw: Buffer): Read {
  const top = partOf(raw);
  const all = leaves(top).filter((p) => !isAttachment(p));
  const plain = all.find((p) => /^text\/plain/i.test(p.headers.get('content-type') ?? 'text/plain'));
  const html = all.find((p) => /^text\/html/i.test(p.headers.get('content-type') ?? ''));
  const plainText = plain ? bodyOf(plain) : null;
  const htmlText = html ? bodyOf(html) : null;
  const links = [
    ...(htmlText
      ? [...htmlText.matchAll(LINK_IN_HTML)].map((m) => withoutEntities(m[1] ?? m[2] ?? m[3] ?? '').trim())
      : []),
    ...(htmlText ? linksInText(textOfHtml(htmlText)) : []),
    ...(plainText ? linksInText(plainText) : []),
  ].filter((link) => /^https?:\/\//i.test(link));
  const from = top.headers.get('from');
  const subject = top.headers.get('subject');
  return {
    from: from === undefined ? null : headerText(from),
    subject: subject === undefined ? null : headerText(subject),
    text:
      plainText !== null
        ? plainText.replace(/\r\n/g, '\n').trim()
        : htmlText !== null
          ? textOfHtml(htmlText)
          : null,
    html: htmlText !== null,
    links: [...new Set(links)],
  };
}
