import { scrubDeep } from '../people/index.ts';
import type { Command } from './grammar.ts';
import type { BecameSecret, Looked, Typed } from './watcher.ts';
import { addToWalk, rewriteWalk, walked } from './walk.ts';

interface KeptText {
  line: number;
  command: Command;
  key: string | null;
  identities: string[];
}

export class StepLog {
  private written = 0;
  private kept: KeptText[] = [];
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
    return looked.typed === 'password' || looked.identities.some((i) => this.secret.has(i));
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
    addToWalk(this.manifestDir, step);
    const textKept = (command.command === 'fill' || command.command === 'type') && ok && !step.hid;
    if (textKept && looked)
      this.kept.push({ line: this.written, command, key: looked.key, identities: looked.identities });
    this.written += 1;
  }

  became(all: readonly BecameSecret[]): void {
    for (const b of all) for (const i of b.identities) this.secret.add(i);
    const keys = new Set(all.map((b) => b.key));
    const now = this.kept.filter(
      (k) => (k.key !== null && keys.has(k.key)) || k.identities.some((i) => this.secret.has(i)),
    );
    for (const k of now) rewriteWalk(this.manifestDir, k.line, walked(k.command, true, 'password'));
    this.kept = this.kept.filter((k) => !now.includes(k));
  }

  keys(): string[] {
    return this.kept.flatMap((k) => (k.key === null ? [] : [k.key]));
  }
}
