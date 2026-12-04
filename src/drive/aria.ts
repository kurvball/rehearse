export interface AriaLine {
  depth: number;
  role: string;
  name: string | null;
}

export const spacedName = (name: string): string => name.replace(/\s+/g, ' ').trim();

export const tidyName = (name: string): string => spacedName(name).replace(/ (?=[,.;:…])/g, '');

export function ariaLine(raw: string): AriaLine | null {
  const depth = (raw.length - raw.trimStart().length) / 2;
  let line = raw.trim().replace(/^- /, '');
  if (line.startsWith("'")) line = line.slice(1, line.lastIndexOf("'")).replaceAll("''", "'");
  const found = /^([a-z][\w-]*)(?: ("(?:[^"\\]|\\.)*"))?(?=$|[\s:[])/.exec(line);
  if (!found) return null;
  return { depth, role: found[1]!, name: found[2] ? spacedName(JSON.parse(found[2]) as string) : null };
}
