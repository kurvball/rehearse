import { isRole, tidyName, type Step } from '../drive/index.ts';
import { keyOf, type Seen } from '../record/index.ts';

const roleOf = (role: string): { role?: string } => (isRole(role) ? { role } : {});

export const MOVES_FOCUS: ReadonlySet<string> = new Set(['Tab', 'Shift+Tab']);
export const SKIPS_AT_MOST = 3;

export class Folding {
  private field: string | null = null;

  private typed(key: string, step: Step): Step | null {
    if (this.field === key) return null;
    this.field = key;
    return step;
  }

  didOf(seen: Seen): Step | null {
    switch (seen.kind) {
      case 'click':
        this.field = null;
        return seen.name ? { click: seen.name, ...roleOf(seen.role) } : null;
      case 'text':
        return this.typed(
          `field ${seen.field}`,
          seen.name ? { fill: seen.name, ...roleOf(seen.role) } : { type: '' },
        );
      case 'unseen':
        return this.typed('unseen', { type: '' });
      case 'choice':
        this.field = null;
        return seen.name ? { fill: seen.name, ...roleOf(seen.role) } : null;
      case 'key': {
        const key = keyOf(seen);
        if (key.as === 'text') return this.typed('unseen', { type: '' });
        if (key.as !== 'key') return null;
        this.field = null;
        return { key: key.key };
      }
      default:
        return null;
    }
  }
}

const sameName = (a: string, b: string): boolean => tidyName(a) === tidyName(b);
const sameRole = (wanted: string | undefined, did: string | undefined): boolean =>
  wanted === undefined || did === undefined || wanted === did;

export function fits(step: Step, did: Step, nextUp = true): boolean {
  if (did.click !== undefined)
    return step.click !== undefined && sameName(step.click, did.click) && sameRole(step.role, did.role);
  if (did.fill !== undefined)
    return (
      (nextUp && step.type !== undefined) ||
      (step.fill !== undefined && sameName(step.fill, did.fill) && sameRole(step.role, did.role))
    );
  if (did.key !== undefined)
    return step.key !== undefined && step.key.toLowerCase() === did.key.toLowerCase();
  return nextUp && did.type !== undefined && step.type !== undefined;
}

export interface Due {
  index: number;
  step: Step & { snapshot: string };
}

export class Progress {
  readonly done = new Set<number>();
  private next = 0;
  private readonly passed = new Set<number>();
  private readonly steps: readonly Step[];

  constructor(steps: readonly Step[]) {
    this.steps = steps;
  }

  tick(index: number): void {
    this.done.add(index);
    this.passed.delete(index);
    for (let i = this.next; i < index; i++)
      if (!this.done.has(i) && this.steps[i]?.snapshot !== undefined) this.passed.add(i);
    this.next = Math.max(this.next, index + 1);
  }

  take(did: Step): number | null {
    let skipped = 0;
    for (let i = this.next; i < this.steps.length && skipped <= SKIPS_AT_MOST; i++) {
      const step = this.steps[i]!;
      if (step.snapshot !== undefined) continue;
      if (fits(step, did, skipped === 0)) {
        this.tick(i);
        return i;
      }
      skipped += 1;
    }
    return null;
  }

  lookingFor(): Due[] {
    const due = [...this.passed];
    for (let i = this.next; this.steps[i]?.snapshot !== undefined; i++) due.push(i);
    return due
      .sort((a, b) => a - b)
      .map((index) => {
        const step = this.steps[index]!;
        return { index, step: { ...step, snapshot: step.snapshot! } };
      });
  }
}
