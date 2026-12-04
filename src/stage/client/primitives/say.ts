import { h } from './h.ts';

export const liveRegion = h('p', { id: 'said', class: 'sr-only', role: 'status', 'aria-live': 'polite' });

const heardAgainIfSame = (text: string, last: string | null): string => (last === text ? `${text} ` : text);

export function say(text: string): void {
  liveRegion.textContent = heardAgainIfSame(text, liveRegion.textContent);
}
