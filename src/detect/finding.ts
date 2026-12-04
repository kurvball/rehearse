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

export const counted = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
