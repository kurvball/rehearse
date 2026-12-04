import { isMap, isPair, isScalar, LineCounter, parseDocument, type Document, type Node } from 'yaml';
import path from 'node:path';
import { RehearseError } from '../errors.ts';

export interface ReadYaml {
  value: unknown;
  lineOf(at: readonly string[], key?: string): number | undefined;
}

function nodeAt(doc: Document, at: readonly string[]): Node | null {
  let node: unknown = doc.contents;
  for (const segment of at) {
    if (isMap(node)) {
      const pair = node.items.find((p) => isScalar(p.key) && String(p.key.value) === segment);
      node = pair?.value ?? null;
    } else if (node && typeof node === 'object' && 'items' in node && Array.isArray(node.items)) {
      node = (node.items as unknown[])[Number(segment)] ?? null;
    } else return null;
  }
  return (node as Node | null) ?? null;
}

export function readYaml(text: string, file: string): ReadYaml {
  const lines = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lines, prettyErrors: false, uniqueKeys: true });
  const first = doc.errors[0];
  if (first) {
    const line = lines.linePos(first.pos[0]).line;
    throw new RehearseError('yaml', `${path.basename(file)}:${line}: ${first.message.split('\n')[0]}`, {
      file,
      line,
    });
  }
  const lineAtOffset = (offset: number | undefined): number | undefined =>
    offset === undefined ? undefined : lines.linePos(offset).line;
  return {
    value: doc.toJS() as unknown,
    lineOf(at, key) {
      const node = nodeAt(doc, at);
      if (key !== undefined && isMap(node)) {
        const pair = node.items.find((p) => isPair(p) && isScalar(p.key) && String(p.key.value) === key);
        if (pair && isScalar(pair.key)) return lineAtOffset(pair.key.range?.[0]);
      }
      if (node && 'range' in node && Array.isArray(node.range)) return lineAtOffset(node.range[0]);
      if (at.length > 0) return this.lineOf(at.slice(0, -1));
      return undefined;
    },
  };
}
