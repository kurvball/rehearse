import { scrubDeep } from '../people/index.ts';
import type { Command } from './grammar.ts';
import type { BecameSecret, Looked, Typed } from './watcher.ts';
import { addToWalk, rewriteWalk, walked, type Walked } from './walk.ts';

interface Text {
  line: number;
  command: Command;
  step: Walked;
  key: string | null;
  identities: string[];
  written: boolean;
}

export class StepLog {
  private lines = 0;
  private texts: Text[] = [];
  private readonly secretKeys = new Set<string>();
  private readonly secret = new Set<string>();
  private readonly manifestDir: string;
  private readonly tokens: Readonly<Record<string, string>>;
  private readonly person: string | null;

  constructor(manifestDir: string, tokens: Readonly<Record<string, string>>, person: string | null) {
    this.manifestDir = manifestDir;
    this.tokens = tokens;
    this.person = person;
  }

  private known(looked: Looked): boolean {
    return (
      looked.typed === 'password' ||
      (looked.key !== null && this.secretKeys.has(looked.key)) ||
      looked.identities.some((i) => this.secret.has(i))
    );
  }

  typedOf(command: Command, before: Looked, after: Looked): Typed {
    if (this.known(before)) return 'password';
    if (command.command === 'fill' && before.choice) return before.typed;
    if (this.known(after)) return 'password';
    if (before.typed !== 'shown' || before.key === null || before.key !== after.key) return 'unseen';
    return command.command === 'fill' || (!before.choice && after.typed === 'shown') ? 'shown' : 'unseen';
  }

  took(command: Command, ok: boolean, typed: Typed, looked: Looked | null): void {
    const step = scrubDeep(walked(command, ok, typed, this.tokens, this.person), this.tokens);
    const holdsText = (command.command === 'fill' || command.command === 'type') && ok && !step.hid;
    if (holdsText && looked) {
      addToWalk(this.manifestDir, walked(command, ok, 'pending'));
      this.texts.push({
        line: this.lines,
        command,
        step,
        key: looked.key,
        identities: looked.identities,
        written: false,
      });
    } else addToWalk(this.manifestDir, holdsText ? walked(command, ok, 'unseen') : step);
    this.lines += 1;
  }

  private isSecret(t: Text): boolean {
    return (t.key !== null && this.secretKeys.has(t.key)) || t.identities.some((i) => this.secret.has(i));
  }

  became(all: readonly BecameSecret[]): void {
    for (const b of all) {
      this.secretKeys.add(b.key);
      for (const i of b.identities) this.secret.add(i);
    }
    const now = this.texts.filter((t) => this.isSecret(t));
    for (const t of now) rewriteWalk(this.manifestDir, t.line, walked(t.command, true, 'password'));
    this.texts = this.texts.filter((t) => !now.includes(t));
  }

  settle(rechecked: readonly BecameSecret[]): void {
    this.became(rechecked);
    for (const t of this.texts)
      if (!t.written) {
        rewriteWalk(this.manifestDir, t.line, t.step);
        t.written = true;
      }
  }

  keys(): string[] {
    return this.texts.flatMap((t) => (t.key === null ? [] : [t.key]));
  }
}
