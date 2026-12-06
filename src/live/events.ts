import type { Step } from '../drive/index.ts';
import type { Message } from '../inbox/index.ts';

export type Side = 'base' | 'head';

export const SIDES: readonly Side[] = ['base', 'head'];

export interface SideShown {
  url: string;
  checkout: string;
  ref: string | null;
}

export type Ending = 'closed' | 'stopped';

export type TryEvent =
  | {
      v: 1;
      type: 'ready';
      scenario: string | null;
      service: string;
      steps: Step[];
      base: SideShown;
      head: SideShown;
    }
  | { v: 1; type: 'step'; side: Side; index: number; step: Step }
  | { v: 1; type: 'off'; side: Side; step: Step }
  | { v: 1; type: 'pointed'; side: Side; role: string; name: string; quote: string }
  | { v: 1; type: 'mail'; side: Side; message: Message }
  | { v: 1; type: 'ended'; why: Ending; side: Side | null; says: string };

export class Channel<T> implements AsyncIterable<T> {
  private readonly queued: T[] = [];
  private readonly waiting: ((result: IteratorResult<T>) => void)[] = [];
  private closed = false;

  push(item: T): void {
    if (this.closed) return;
    const waiting = this.waiting.shift();
    if (waiting) waiting({ value: item, done: false });
    else this.queued.push(item);
  }

  close(): void {
    this.closed = true;
    for (const waiting of this.waiting.splice(0)) waiting({ value: undefined, done: true });
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: () => {
        if (this.queued.length > 0) return Promise.resolve({ value: this.queued.shift() as T, done: false });
        if (this.closed) return Promise.resolve({ value: undefined, done: true });
        return new Promise((resolve) => this.waiting.push(resolve));
      },
    };
  }
}
