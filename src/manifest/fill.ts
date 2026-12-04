const PLACEHOLDER = /\{\{\s*([A-Za-z_][A-Za-z0-9_.-]*)\s*\}\}/g;

export type Vars = Readonly<Record<string, string | number | null | undefined>>;

export const fill = (template: string, vars: Vars): string =>
  template.replace(PLACEHOLDER, (asWritten, name: string) => {
    const v = vars[name];
    return v === undefined || v === null ? asWritten : String(v);
  });

export const placeholdersIn = (template: string): string[] =>
  [...template.matchAll(PLACEHOLDER)].map((m) => m[1]!);

export const fillEnv = (env: Readonly<Record<string, string>>, vars: Vars): Record<string, string> =>
  Object.fromEntries(Object.entries(env).map(([k, v]) => [k, fill(v, vars)]));
