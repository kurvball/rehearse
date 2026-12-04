import { fileInTheCopy, fromTheCopy, staticCopy } from './static.ts';

const refusedByTheStage = (answer: { ok?: boolean; error?: { says: string } }): boolean =>
  answer.ok === false && answer.error !== undefined;

export async function api<T>(path: string, body?: unknown): Promise<T> {
  if (staticCopy) return fromTheCopy<T>(path, body);
  const r = await fetch(
    path,
    body === undefined
      ? {}
      : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
  );
  const json = (await r.json()) as T & { ok?: boolean; error?: { says: string } };
  if (!r.ok || refusedByTheStage(json))
    throw new Error(json.error?.says ?? `The stage answered ${r.status}.`);
  return json;
}

export const fileUrl = (file: string): string =>
  staticCopy ? fileInTheCopy(file) : `/files?path=${encodeURIComponent(file)}`;
