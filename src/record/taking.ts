import { isRole, type Picked, type Step } from '../drive/index.ts';
import { PASSWORD, PASSWORD_NOTE, UNSEEN, UNSEEN_NOTE, type Taken } from './flow.ts';
import { keyOf } from './keys.ts';
import type { Seen } from './page.ts';

export type Picker = (name: string, role: string | null) => Promise<Picked>;

export type PickerBefore = (name: string, role: string | null) => Picked | null;

const either = (now: Picked, before: Picked | null): Picked =>
  now === 'many' || before === 'many' ? 'many' : now === 'one' || before === 'one' ? 'one' : 'none';

const MOST_SHOWN = 60;

interface Folding {
  field: string;
  taken: Taken | null;
  same: string | null;
  note: number | null;
}

const after = (n: number): string => (n === 0 ? 'Before the first step' : `After step ${n}`);

const shown = (text: string): string =>
  `“${text.length > MOST_SHOWN ? `${text.slice(0, MOST_SHOWN)}…` : text}”`;

export const sameNameWords = (role: string, name: string): string =>
  `More than one ${role} is named “${name}”, so the flow can’t tell them apart and stops here: give each its own name, then run it.`;

export const namelessWords = (n: number): string =>
  `${after(n)}, a click on something with no role and name was left out: give it one, such as a button with words in it, and record again.`;

export const unknownKeyWords = (n: number, key: string): string =>
  `${after(n)}, the key ${key} was left out: a flow presses keys as Playwright names them, and this isn't one.`;

export const namelessFieldWords = (n: number, text: string | null): string =>
  `${after(n)}, ${text === null ? 'text' : shown(text)} was typed into a field with no name, and left out: give the field a label, and record again.`;

export const frameWords = (n: number, name: string): string =>
  `${after(n)}, you used ${name ? `the frame “${name}”` : 'a frame'}: Rehearse can’t see inside a frame, so what you did there was left out.`;

export const LONG_NOTE = `The text was longer than 100,000 characters, so Rehearse didn’t record it: write what the flow types in place of ${UNSEEN}.`;

export const repeatedWords = (field: string, label: string): string =>
  `More than one option of “${field}” is labelled “${label}”, so the flow chooses the first: give each its own label.`;

export const severalWords = (field: string, label: string): string =>
  `“${field}” had more than one option chosen, and a fill chooses one: the flow keeps “${label}”.`;

const joined = (...notes: (string | null | false)[]): string | null =>
  [...new Set(notes.filter((n): n is string => Boolean(n)))].join(' ') || null;

export class Taking {
  readonly taken: Taken[] = [];
  readonly notes: string[] = [];
  private folding: Folding | null = null;
  private readonly fields = new Map<string, Set<number>>();
  private readonly pick: Picker;
  private readonly told: (step: Step) => void;

  constructor(pick: Picker, told: (step: Step) => void = () => undefined) {
    this.pick = pick;
    this.told = told;
  }

  private push(taken: Taken, folding: Omit<Folding, 'taken'> | null): void {
    this.taken.push(taken);
    this.folding = folding && { ...folding, taken };
    this.told(taken.step);
  }

  private async named(
    role: string,
    name: string,
    before: PickerBefore,
  ): Promise<{ role?: string; note: string | null }> {
    const known = isRole(role) ? role : null;
    const alone = either(await this.pick(name, null), before(name, null));
    if (alone === 'one' || !known)
      return { note: alone === 'many' ? sameNameWords(known ?? 'element', name) : null };
    const narrowed = alone === 'many' ? either(await this.pick(name, known), before(name, known)) : 'none';
    return { role: known, note: narrowed === 'many' ? sameNameWords(known, name) : null };
  }

  private sharesItsName(role: string, name: string, field: number): string | null {
    const key = `${role}\0${name}`;
    const all = this.fields.get(key) ?? new Set<number>();
    all.add(field);
    this.fields.set(key, all);
    return all.size > 1 ? sameNameWords(isRole(role) ? role : 'element', name) : null;
  }

  private async field(seen: Extract<Seen, { kind: 'text' | 'choice' }>, before: PickerBefore): Promise<void> {
    const key = `field ${seen.field}`;
    const text = seen.kind === 'text';
    const secret = text && seen.secret;
    const long = text && seen.long === true;
    const value = secret ? PASSWORD : long ? UNSEEN : (seen.value ?? '');
    const notes = (same: string | null) =>
      joined(
        same,
        secret && PASSWORD_NOTE,
        long && LONG_NOTE,
        !text && seen.repeated && repeatedWords(seen.name, value),
        !text && seen.several && severalWords(seen.name, value),
      );
    const now = this.folding?.field === key ? this.folding : null;
    if (!seen.name) {
      const words = namelessFieldWords(this.taken.length, secret || long ? null : value);
      if (now?.note !== null && now?.note !== undefined) this.notes[now.note] = words;
      else {
        this.notes.push(words);
        this.folding = { field: key, taken: null, same: null, note: this.notes.length - 1 };
      }
      return;
    }
    if (now?.taken) {
      now.taken.step.with = value;
      now.taken.note = notes(now.same);
      return;
    }
    const { role, note } = await this.named(seen.role, seen.name, before);
    const same = joined(note, this.sharesItsName(seen.role, seen.name, seen.field));
    this.push(
      { step: { fill: seen.name, ...(role && { role }), with: value }, note: notes(same) },
      { field: key, same, note: null },
    );
  }

  async take(seen: Seen, before: PickerBefore = () => null): Promise<void> {
    switch (seen.kind) {
      case 'click': {
        if (!seen.name) {
          this.folding = null;
          this.notes.push(namelessWords(this.taken.length));
          return;
        }
        const { role, note } = await this.named(seen.role, seen.name, before);
        this.push({ step: { click: seen.name, ...(role && { role }) }, note }, null);
        return;
      }
      case 'text':
      case 'choice':
        return this.field(seen, before);
      case 'unseen':
        if (this.folding?.field !== 'unseen')
          this.push(
            { step: { type: UNSEEN }, note: UNSEEN_NOTE },
            { field: 'unseen', same: null, note: null },
          );
        return;
      case 'frame':
        this.folding = null;
        this.notes.push(frameWords(this.taken.length, seen.name));
        return;
      case 'key': {
        const key = keyOf(seen);
        if (key.as === 'nothing') return;
        if (key.as === 'unknown') {
          this.folding = null;
          this.notes.push(unknownKeyWords(this.taken.length, key.key));
          return;
        }
        if (key.as === 'text') {
          const step = this.folding?.field === 'keys' ? this.folding.taken?.step : undefined;
          if (step) step.type = `${step.type ?? ''}${key.text}`;
          else this.push({ step: { type: key.text }, note: null }, { field: 'keys', same: null, note: null });
          return;
        }
        this.push({ step: { key: key.key }, note: null }, null);
        return;
      }
    }
  }
}
