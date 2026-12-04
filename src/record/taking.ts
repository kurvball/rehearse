import { isRole, type Picked, type Step } from '../drive/index.ts';
import { NOT_PLAIN_NOTE, PASSWORD, PASSWORD_NOTE, UNSEEN, UNSEEN_NOTE, type Taken } from './flow.ts';
import { keyOf } from './keys.ts';
import type { Seen } from './page.ts';

export type Picker = (name: string, role: string | null) => Promise<Picked>;

export type PickerBefore = (name: string, role: string | null) => Picked | null;

const either = (now: Picked, before: Picked | null): Picked =>
  now === 'many' || before === 'many' ? 'many' : now === 'one' || before === 'one' ? 'one' : 'none';

interface Field {
  field: string;
  identities: string[];
  same: string | null;
  secret: boolean;
  plain: boolean;
  long: boolean;
}

interface Folding {
  field: string;
  taken: Taken | null;
  nameless: number | null;
}

interface FieldTaken {
  taken: Taken;
  about: Field;
}

interface Choice {
  taken: Taken;
  field: string;
  identities: string[];
  name: string;
  same: string | null;
  secret: boolean;
  value: string;
  repeated: boolean;
  several: boolean;
}

interface NamelessNote {
  note: number;
  after: number;
  chars: number | null;
  field: string;
  identities: string[];
}

const after = (n: number): string => (n === 0 ? 'Before the first step' : `After step ${n}`);

export const sameNameWords = (role: string, name: string): string =>
  `More than one ${role} is named “${name}”, so the flow can’t tell them apart and stops here: give each its own name, then run it.`;

export const namelessWords = (n: number): string =>
  `${after(n)}, a click on something with no role and name was left out: give it one, such as a button with words in it, and record again.`;

export const unknownKeyWords = (n: number, key: string): string =>
  `${after(n)}, the key ${key} was left out: a flow presses keys as Playwright names them, and this isn't one.`;

export const namelessFieldWords = (n: number, chars: number | null): string =>
  `${after(n)}, ${chars === null ? 'text was' : `${chars} character${chars === 1 ? ' was' : 's were'}`} typed into a field with no name, and left out: give the field a label, and record again.`;

export const frameWords = (n: number, name: string): string =>
  `${after(n)}, you used ${name ? `the frame “${name}”` : 'a frame'}: Rehearse can’t see inside a frame, so what you did there was left out.`;

export const LONG_NOTE = `The text was longer than 100,000 characters, so Rehearse didn’t record it: write what the flow types in place of ${UNSEEN}.`;

export const repeatedWords = (field: string, label: string | null): string =>
  `More than one option of “${field}” is labelled ${label === null ? 'as the chosen one is' : `“${label}”`}, so the flow chooses the first: give each its own label.`;

export const severalWords = (field: string, label: string | null): string =>
  `“${field}” had more than one option chosen, and a fill chooses one: the flow keeps ${label === null ? 'the first' : `“${label}”`}.`;

const joined = (...notes: (string | null | false)[]): string | null =>
  [...new Set(notes.filter((n): n is string => Boolean(n)))].join(' ') || null;

const textFor = (f: Field, value: string | null): string =>
  f.secret ? PASSWORD : !f.plain || f.long || value === null ? UNSEEN : value;

const notesFor = (f: Field): string | null =>
  joined(
    f.same,
    f.secret && PASSWORD_NOTE,
    !f.secret && !f.plain && NOT_PLAIN_NOTE,
    !f.secret && f.long && LONG_NOTE,
  );

export class Taking {
  readonly taken: Taken[] = [];
  readonly notes: string[] = [];
  private folding: Folding | null = null;
  private readonly fields = new Map<string, Set<string>>();
  private readonly texts: FieldTaken[] = [];
  private readonly nameless: NamelessNote[] = [];
  private readonly secretIdentities = new Set<string>();
  private readonly secretFields = new Set<string>();
  private readonly choices: Choice[] = [];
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

  private known(field: string, identities: readonly string[]): boolean {
    return this.secretFields.has(field) || identities.some((i) => this.secretIdentities.has(i));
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

  private sharesItsName(role: string, name: string, field: string): string | null {
    const key = `${role}\0${name}`;
    const all = this.fields.get(key) ?? new Set<string>();
    all.add(field);
    this.fields.set(key, all);
    return all.size > 1 ? sameNameWords(isRole(role) ? role : 'element', name) : null;
  }

  fieldKeys(): string[] {
    return [
      ...this.texts.map((t) => t.about.field),
      ...this.choices.map((c) => c.field),
      ...this.nameless.map((n) => n.field),
    ];
  }

  becameSecret(field: string | null, identities: readonly string[]): void {
    if (field) this.secretFields.add(field);
    for (const i of identities) this.secretIdentities.add(i);
    for (const t of this.texts)
      if (!t.about.secret && this.known(t.about.field, t.about.identities)) {
        t.about.secret = true;
        t.taken.step.with = PASSWORD;
        t.taken.note = notesFor(t.about);
      }
    for (const c of this.choices)
      if (!c.secret && this.known(c.field, c.identities)) {
        c.secret = true;
        c.value = '';
        this.chosen(c);
      }
    for (const n of this.nameless)
      if (n.chars !== null && this.known(n.field, n.identities)) {
        n.chars = null;
        this.notes[n.note] = namelessFieldWords(n.after, null);
      }
  }

  private text(seen: Extract<Seen, { kind: 'text' }>, before: PickerBefore): Promise<void> | void {
    const key = `field ${seen.field}`;
    const now = this.folding?.field === key ? this.folding : null;
    const secret = seen.secret || this.known(seen.field, seen.identities);
    if (secret) this.becameSecret(seen.field, seen.identities);
    const about = { secret, plain: seen.plain, long: seen.long === true };
    const chars = secret || !seen.plain || seen.value === null ? null : seen.value.length;
    if (!seen.name) {
      if (now?.nameless !== null && now?.nameless !== undefined) {
        const n = this.nameless[now.nameless]!;
        n.chars = chars;
        this.notes[n.note] = namelessFieldWords(n.after, chars);
        return;
      }
      this.notes.push(namelessFieldWords(this.taken.length, chars));
      this.nameless.push({
        note: this.notes.length - 1,
        after: this.taken.length,
        chars,
        field: seen.field,
        identities: seen.identities,
      });
      this.folding = { field: key, taken: null, nameless: this.nameless.length - 1 };
      return;
    }
    const folded = now?.taken ? this.texts.find((t) => t.taken === now.taken) : undefined;
    if (folded) {
      Object.assign(folded.about, about, { secret: folded.about.secret || secret });
      folded.taken.step.with = textFor(folded.about, seen.value);
      folded.taken.note = notesFor(folded.about);
      return;
    }
    return this.newText(seen, before, about);
  }

  private async newText(
    seen: Extract<Seen, { kind: 'text' }>,
    before: PickerBefore,
    about: Pick<Field, 'secret' | 'plain' | 'long'>,
  ): Promise<void> {
    const { role, note } = await this.named(seen.role, seen.name, before);
    const field: Field = {
      field: seen.field,
      identities: seen.identities,
      same: joined(note, this.sharesItsName(seen.role, seen.name, seen.field), seen.nameNote ?? null),
      ...about,
    };
    const taken: Taken = {
      step: { fill: seen.name, ...(role && { role }), with: textFor(field, seen.value) },
      note: notesFor(field),
    };
    this.texts.push({ taken, about: field });
    this.push(taken, { field: `field ${seen.field}`, nameless: null });
  }

  private chosen(c: Choice): void {
    const label = c.secret ? null : c.value;
    c.taken.step.with = c.secret ? PASSWORD : c.value;
    c.taken.note = joined(
      c.same,
      c.secret && PASSWORD_NOTE,
      c.repeated && repeatedWords(c.name, label),
      c.several && severalWords(c.name, label),
    );
  }

  private async choice(seen: Extract<Seen, { kind: 'choice' }>, before: PickerBefore): Promise<void> {
    const key = `field ${seen.field}`;
    const secret = seen.secret || this.known(seen.field, seen.identities);
    if (secret) this.becameSecret(seen.field, seen.identities);
    const now = { secret, value: secret ? '' : seen.value, repeated: seen.repeated, several: seen.several };
    const folded =
      this.folding?.field === key ? this.choices.find((c) => c.taken === this.folding?.taken) : null;
    if (folded) {
      Object.assign(folded, now, { secret: folded.secret || secret });
      this.chosen(folded);
      return;
    }
    const { role, note } = await this.named(seen.role, seen.name, before);
    const c: Choice = {
      taken: { step: { fill: seen.name, ...(role && { role }) }, note: null },
      field: seen.field,
      identities: seen.identities,
      name: seen.name,
      same: joined(note, seen.nameNote ?? null),
      ...now,
    };
    this.chosen(c);
    this.choices.push(c);
    this.push(c.taken, { field: key, nameless: null });
  }

  private unseen(): void {
    if (this.folding?.field !== 'unseen')
      this.push({ step: { type: UNSEEN }, note: UNSEEN_NOTE }, { field: 'unseen', nameless: null });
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
        this.push(
          { step: { click: seen.name, ...(role && { role }) }, note: joined(note, seen.nameNote ?? null) },
          null,
        );
        return;
      }
      case 'text':
        return this.text(seen, before);
      case 'choice':
        return this.choice(seen, before);
      case 'secret':
        this.becameSecret(seen.key, seen.identities);
        return;
      case 'unseen':
        this.unseen();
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
          this.unseen();
          return;
        }
        this.push({ step: { key: key.key }, note: null }, null);
        return;
      }
    }
  }
}
