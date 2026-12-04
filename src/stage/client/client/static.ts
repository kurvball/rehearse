interface CopiedIndex {
  scenarios: { id: string; data: string }[];
}

export const staticCopy = document.documentElement.dataset.stage === 'static';

const NEEDS_THE_STAGE = 'This is a static copy of a comparison: rehearse stage runs it live.';

let copiedIndex: Promise<CopiedIndex> | null = null;

async function copied<T>(file: string): Promise<T> {
  const r = await fetch(file);
  if (!r.ok) throw new Error(`This static copy has no ${file} (${r.status}).`);
  return (await r.json()) as T;
}

const indexOfTheCopy = (): Promise<CopiedIndex> => (copiedIndex ??= copied<CopiedIndex>('data/index.json'));

export async function fromTheCopy<T>(asked: string, body: unknown): Promise<T> {
  if (body !== undefined) throw new Error(NEEDS_THE_STAGE);
  const url = new URL(asked, 'http://stage.invalid');
  if (url.pathname === '/api/index') return (await indexOfTheCopy()) as T;
  if (url.pathname === '/api/scenario') {
    const id = url.searchParams.get('id') ?? '';
    const row = (await indexOfTheCopy()).scenarios.find((s) => s.id === id);
    if (!row) throw new Error(`This static copy has no scenario “${id}”.`);
    return copied<T>(row.data);
  }
  if (url.pathname === '/api/tries') return { v: 1, tries: [] } as T;
  throw new Error(NEEDS_THE_STAGE);
}

export const fileInTheCopy = (file: string): string => file.split('/').map(encodeURIComponent).join('/');
