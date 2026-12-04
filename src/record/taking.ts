import { isRole, type Picked, type Step } from '../drive/index.ts';
import { PASSWORD, PASSWORD_NOTE, type Taken } from './flow.ts';
import { keyOf } from './keys.ts';
import type { Seen } from './page.ts';

export type Picker = (name: string, role: string | null) => Promise<Picked>;

export type PickerBefore = (name: string, role: string | null) => Picked | null;

const either = (now: Picked, before: Picked | null): Picked =>
  now === 'many' || before === 'many' ? 'many' : now === 'one' || before === 'one' ? 'one' : 'none';

interface Folding {
  field: string;
  taken: Taken;
}

export const sameNameWords = (role: string, name: string): string =>
  `More than one ${role} is named “${name}”, so the flow can’t tell them apart and stops here: give each its own name, then run it.`;

export const namelessWords = (after: number): string =>
  `${after === 0 ? 'Before the first step' : `After step ${after}`}, a click on something with no role and name was left out: give it one, such as a button with words in it, and record again.`;

export const unknownKeyWords = (after: number, key: string): string =>
  `${after === 0 ? 'Before the first step' : `After step ${after}`}, the key ${key} was left out: a flow presses keys as Playwright names them, and this isn't one.`;

export class Taking {
  readonly taken: Taken[] = [];
  readonly notes: string[] = [];
  private folding: Folding | null = null;
  private readonly pick: Picker;
  private readonly told: (step: Step) => void;
  private readonly before: PickerBefore;

  constructor(pick: Picker, told: (step: Step) => void = () => undefined, before: PickerBefore = () => null) {
    this.pick = pick;
    this.told = told;
    this.before = before;
  }

  private push(taken: Taken, field: string | null): void {
    this.taken.push(taken);
    this.folding = field === null ? null : { field, taken };
    this.told(taken.step);
  }

  private async named(role: string, name: string): Promise<{ role?: string; note: string | null }> {
    const known = isRole(role) ? role : null;
    const alone = either(await this.pick(name, null), this.before(name, null));
    if (alone === 'one' || !known)
      return { note: alone === 'many' ? sameNameWords(known ?? 'element', name) : null };
    const narrowed =
      alone === 'many' ? either(await this.pick(name, known), this.before(name, known)) : 'none';
    return { role: known, note: narrowed === 'many' ? sameNameWords(known, name) : null };
  }

  async take(seen: Seen): Promise<void> {
    switch (seen.kind) {
      case 'click': {
        if (!seen.name) {
          this.folding = null;
          this.notes.push(namelessWords(this.taken.length));
          return;
        }
        const { role, note } = await this.named(seen.role, seen.name);
        this.push({ step: { click: seen.name, ...(role && { role }) }, note }, null);
        return;
      }
      case 'text':
      case 'choice': {
        const field = `${seen.kind}\0${seen.role}\0${seen.name}`;
        const secret = seen.kind === 'text' && seen.secret;
        const value = secret ? PASSWORD : (seen.value ?? '');
        if (this.folding?.field === field) {
          const step = this.folding.taken.step;
          if (step.fill !== undefined) step.with = value;
          else step.type = value;
          return;
        }
        if (!seen.name) {
          if (value) this.push({ step: { type: value }, note: secret ? PASSWORD_NOTE : null }, field);
          return;
        }
        const { role, note } = await this.named(seen.role, seen.name);
        const notes = [note, secret ? PASSWORD_NOTE : null].filter((n): n is string => n !== null);
        this.push(
          { step: { fill: seen.name, ...(role && { role }), with: value }, note: notes.join(' ') || null },
          field,
        );
        return;
      }
      case 'key': {
        const key = keyOf(seen);
        if (key.as === 'nothing') return;
        if (key.as === 'unknown') {
          this.folding = null;
          this.notes.push(unknownKeyWords(this.taken.length, key.key));
          return;
        }
        if (key.as === 'text') {
          if (this.folding?.field === 'keys') {
            const step = this.folding.taken.step;
            step.type = `${step.type ?? ''}${key.text}`;
            return;
          }
          this.push({ step: { type: key.text }, note: null }, 'keys');
          return;
        }
        this.push({ step: { key: key.key }, note: null }, null);
        return;
      }
    }
  }
}
