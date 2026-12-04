export class RehearseError extends Error {
  override name = 'RehearseError';
  readonly code: string;
  readonly says: string;
  readonly file: string | undefined;
  readonly line: number | undefined;
  readonly exit: 1 | 2;

  constructor(code: string, says: string, at: { file?: string; line?: number; exit?: 1 | 2 } = {}) {
    super(says);
    this.code = code;
    this.says = says;
    this.file = at.file;
    this.line = at.line;
    this.exit = at.exit ?? (code === 'usage' ? 2 : 1);
  }
}

export const usage = (says: string): RehearseError => new RehearseError('usage', says, { exit: 2 });

export const errorText = (error: unknown): string =>
  error instanceof Error ? error.message.split('\n')[0] || error.name : String(error);

export interface ErrorJson {
  v: 1;
  ok: false;
  error: { code: string; says: string; file?: string; line?: number };
}

export function errorJson(error: unknown): ErrorJson {
  if (error instanceof RehearseError)
    return {
      v: 1,
      ok: false,
      error: {
        code: error.code,
        says: error.says,
        ...(error.file !== undefined && { file: error.file }),
        ...(error.line !== undefined && { line: error.line }),
      },
    };
  return { v: 1, ok: false, error: { code: 'crashed', says: `Rehearse stopped: ${errorText(error)}` } };
}
