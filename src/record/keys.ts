import { isKey } from '../drive/index.ts';

export interface KeySeen {
  key: string;
  code: string;
  control: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
  inField: boolean;
  multiline: boolean;
  choosing: boolean;
}

export type KeyTaken =
  | { as: 'key'; key: string }
  | { as: 'text'; text: string }
  | { as: 'nothing' }
  | { as: 'unknown'; key: string };

const NAMED: Readonly<Record<string, string>> = {
  Enter: 'Enter',
  Escape: 'Escape',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  ' ': 'Space',
  ArrowUp: 'ArrowUp',
  ArrowDown: 'ArrowDown',
  ArrowLeft: 'ArrowLeft',
  ArrowRight: 'ArrowRight',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`F${i + 1}`, `F${i + 1}`])),
};

const PUNCTUATION_BY_CODE: Readonly<Record<string, string>> = {
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Equal: '=',
  Minus: '-',
};

const ONLY_A_MODIFIER = new Set([
  'Shift',
  'Control',
  'Alt',
  'AltGraph',
  'Meta',
  'CapsLock',
  'NumLock',
  'ScrollLock',
  'Fn',
  'FnLock',
  'Hyper',
  'Super',
  'Symbol',
  'SymbolLock',
  'Dead',
  'Compose',
  'Process',
  'Unidentified',
]);

const MOVES_THE_CARET = new Set(['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);
const EDITS_THE_TEXT = /^[acvxyz]$/;
const LEAVES_A_CHOICE = new Set(['Tab', 'Escape']);

function baseOf(k: KeySeen): string | null {
  const named = NAMED[k.key];
  if (named) return named;
  const letter = /^Key([A-Z])$/.exec(k.code)?.[1]?.toLowerCase();
  const digit = /^Digit(\d)$/.exec(k.code)?.[1];
  const mark = PUNCTUATION_BY_CODE[k.code];
  return letter ?? digit ?? mark ?? (k.key.length === 1 ? k.key.toLowerCase() : null);
}

const madeByAlt = (k: KeySeen): boolean =>
  k.alt && !k.meta && k.key.length === 1 && k.key.toLowerCase() !== (baseOf({ ...k, key: '' }) ?? '');

export function keyOf(k: KeySeen): KeyTaken {
  if (ONLY_A_MODIFIER.has(k.key)) return { as: 'nothing' };
  const composed = madeByAlt(k);
  const chord = (k.control || k.alt || k.meta) && !composed;
  const printable = k.key.length === 1 && !chord;
  if (k.choosing && !chord && !LEAVES_A_CHOICE.has(k.key)) return { as: 'nothing' };
  if (k.inField) {
    if (printable || (!k.control && !k.meta && !NAMED[k.key])) return { as: 'nothing' };
    if (!chord && MOVES_THE_CARET.has(k.key)) return { as: 'nothing' };
    if (k.multiline && k.key === 'Enter' && !chord) return { as: 'nothing' };
    if ((k.control || k.meta) && !k.alt && EDITS_THE_TEXT.test(baseOf(k) ?? '')) return { as: 'nothing' };
  } else if (printable && k.key !== ' ') return { as: 'text', text: k.key };
  const base = baseOf(k);
  const name = [k.control && 'Control', k.alt && 'Alt', k.shift && 'Shift', k.meta && 'Meta', base]
    .filter(Boolean)
    .join('+');
  if (base && isKey(name)) return { as: 'key', key: name };
  return k.inField ? { as: 'nothing' } : { as: 'unknown', key: name || k.key };
}
