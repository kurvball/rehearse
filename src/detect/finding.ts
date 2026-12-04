export interface Finding {
  kind: string;
  name?: string;
  from: string;
  count?: number;
  written: boolean;
  why: string;
  next?: string;
}

export interface Detected {
  base: string;
  findings: Finding[];
  next: string[];
}

export const GUIDE = 'https://rehearse.kurvball.ca';

export const hasControl = (text: string): boolean => /[\p{Cc}\u2028\u2029]/u.test(text);

export const printable = (text: string): string =>
  text.replace(/[\p{Cc}\u2028\u2029]/gu, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

export const counted = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
