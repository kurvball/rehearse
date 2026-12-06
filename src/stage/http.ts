import type { IncomingMessage, ServerResponse } from 'node:http';
import { RehearseError, errorText } from '../errors.ts';
import { withoutKeysDeep } from '../keys/index.ts';
import type { Manifest } from '../manifest/index.ts';

export type Side = 'base' | 'head';

export type Handler = (req: IncomingMessage, url: URL) => Promise<unknown>;

export const json = (res: ServerResponse, status: number, body: unknown): void => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(withoutKeysDeep(body)));
};

export const fail = (res: ServerResponse, status: number, code: string, says: string): void =>
  json(res, status, { v: 1, ok: false, error: { code, says } });

export function answer(res: ServerResponse, work: Promise<unknown>): void {
  work.then(
    (body) => json(res, 200, body),
    (error: unknown) =>
      fail(
        res,
        error instanceof RehearseError && error.code !== 'crashed' ? 400 : 500,
        error instanceof RehearseError ? error.code : 'crashed',
        errorText(error),
      ),
  );
}

export async function bodyOf(req: IncomingMessage): Promise<Record<string, unknown>> {
  let text = '';
  for await (const chunk of req) text += String(chunk);
  try {
    return JSON.parse(text || '{}') as Record<string, unknown>;
  } catch {
    throw new RehearseError('usage', 'The stage takes JSON.');
  }
}

export const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

export const sideOf = (v: unknown): Side => (v === 'base' ? 'base' : 'head');

export function worldIn(m: Manifest, v: unknown): string | null {
  const w = str(v);
  if (w !== null && !(w in m.worlds))
    throw new RehearseError('no_world', `There is no world “${w}” in rehearse.yaml.`);
  return w;
}

export const SPEAKER_KINDS = ['person', 'agent', 'teammate', 'system'] as const;

export interface Speaker {
  kind: (typeof SPEAKER_KINDS)[number];
  name: string;
  onBehalfOf?: string;
}

const NAMED_AT_MOST = 200;

export const nameIn = (v: unknown): string | null => {
  const name =
    typeof v === 'string'
      ? v
          .replace(/\s+/g, ' ')
          .replace(/[\p{Cc}\p{Cf}]/gu, '')
          .trim()
      : '';
  return name && [...name].length <= NAMED_AT_MOST ? name : null;
};

export function speakerIn(v: unknown): Speaker | undefined {
  if (v === undefined || v === null) return undefined;
  const given = typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const kind = SPEAKER_KINDS.find((k) => k === given.kind);
  const name = nameIn(given.name);
  const onBehalfOf = given.onBehalfOf === undefined ? undefined : nameIn(given.onBehalfOf);
  if (!kind || !name || onBehalfOf === null)
    throw new RehearseError(
      'usage',
      `Say who answered as speaker: { kind, name, onBehalfOf? }, the kind ${SPEAKER_KINDS.join(', ')}, each name up to ${NAMED_AT_MOST} characters.`,
    );
  return { kind, name, ...(onBehalfOf !== undefined && { onBehalfOf }) };
}

export function personIn(m: Manifest, v: unknown): string | null {
  const p = str(v);
  if (p !== null && !(p in m.people))
    throw new RehearseError('no_person', `There is no person “${p}” in rehearse.yaml.`);
  return p;
}
