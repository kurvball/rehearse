export const ROLES = [
  'alert',
  'alertdialog',
  'application',
  'article',
  'banner',
  'blockquote',
  'button',
  'caption',
  'cell',
  'checkbox',
  'code',
  'columnheader',
  'combobox',
  'complementary',
  'contentinfo',
  'definition',
  'deletion',
  'dialog',
  'directory',
  'document',
  'emphasis',
  'feed',
  'figure',
  'form',
  'generic',
  'grid',
  'gridcell',
  'group',
  'heading',
  'img',
  'insertion',
  'link',
  'list',
  'listbox',
  'listitem',
  'log',
  'main',
  'marquee',
  'math',
  'meter',
  'menu',
  'menubar',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'navigation',
  'none',
  'note',
  'option',
  'paragraph',
  'presentation',
  'progressbar',
  'radio',
  'radiogroup',
  'region',
  'row',
  'rowgroup',
  'rowheader',
  'scrollbar',
  'search',
  'searchbox',
  'separator',
  'slider',
  'spinbutton',
  'status',
  'strong',
  'subscript',
  'superscript',
  'switch',
  'tab',
  'table',
  'tablist',
  'tabpanel',
  'term',
  'textbox',
  'time',
  'timer',
  'toolbar',
  'tooltip',
  'tree',
  'treegrid',
  'treeitem',
] as const;
export type Role = (typeof ROLES)[number];
export const isRole = (v: unknown): v is Role =>
  typeof v === 'string' && (ROLES as readonly string[]).includes(v);

const NAMED_KEYS = [
  'Enter',
  'Escape',
  'Tab',
  'Backspace',
  'Delete',
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
];
const MODIFIERS = ['ControlOrMeta', 'Meta', 'Control', 'Alt', 'Shift'];
const KEY = new RegExp(
  `^(?:(?:${MODIFIERS.join('|')})\\+)*(?:${NAMED_KEYS.join('|')}|F(?:[1-9]|1[0-2])|[a-z0-9]|[,./;'\`\\[\\]\\\\=-])$`,
);
export const isKey = (v: unknown): v is string => typeof v === 'string' && KEY.test(v);

export interface Step {
  click?: string;
  type?: string;
  key?: string;
  snapshot?: string;
  fill?: string;
  with?: string;
  literal?: boolean;
  role?: string;
}

export const VERBS = [
  'start',
  'click',
  'type',
  'key',
  'fill',
  'snapshot',
  'screenshot',
  'record',
  'stop',
] as const;
export type Verb = (typeof VERBS)[number];

export type Command =
  | { command: 'start' }
  | { command: 'click'; name: string; role: Role | null }
  | { command: 'type'; text: string }
  | { command: 'key'; key: string }
  | { command: 'fill'; name: string; role: Role | null; text: string }
  | { command: 'snapshot'; name: string | null; role: Role | null }
  | { command: 'screenshot'; file: string }
  | { command: 'record'; file: string }
  | { command: 'stop' };

export type Failure = 'usage' | 'not_found' | 'ambiguous' | 'not_running' | 'timed_out' | 'crashed';

export type DriveResult =
  | {
      v: 1;
      ok: true;
      command: Verb;
      ms: number;
      file: string | null;
      tree: string | null;
      driver: string | null;
      errors?: string[];
      said?: string | null;
    }
  | {
      v: 1;
      ok: false;
      command: Verb | null;
      ms: number;
      failure: Failure;
      says: string;
      driver: string | null;
    };

export const FAILURE_WORDS = {
  not_found: (name: string | null) => `Nothing on screen is named ${name ? `“${name}”` : 'that'}.`,
  ambiguous: (name: string | null) =>
    `More than one element is named ${name ? `“${name}”` : 'that'}: give \`--role\` to say which.`,
  not_running: () => 'Nothing is being driven: start with `rehearse drive start`.',
  timed_out: (name: string | null) => `${name ? `“${name}”` : 'It'} didn’t answer in time.`,
  crashed: () => 'The app stopped while Rehearse was driving it.',
};

export const EXIT = { done: 0, failed: 1, usage: 2 } as const;
export const exitOf = (r: DriveResult): number =>
  r.ok ? EXIT.done : r.failure === 'usage' ? EXIT.usage : EXIT.failed;

export function stepCommand(step: Step): Command {
  const role = isRole(step.role) ? step.role : null;
  if (step.click !== undefined) return { command: 'click', name: step.click, role };
  if (step.type !== undefined) return { command: 'type', text: step.type };
  if (step.key !== undefined) return { command: 'key', key: step.key };
  if (step.fill !== undefined) return { command: 'fill', name: step.fill, role, text: step.with ?? '' };
  return { command: 'snapshot', name: step.snapshot ?? null, role };
}

export function stepWords(step: Step): string {
  const role = step.role ? ` (${step.role})` : '';
  if (step.click !== undefined) return `click “${step.click}”${role}`;
  if (step.type !== undefined) return `type “${step.type}”`;
  if (step.key !== undefined) return `press ${step.key}`;
  if (step.fill !== undefined) return `fill “${step.fill}”${role} with “${step.with ?? ''}”`;
  return `look at “${step.snapshot}”${role}`;
}

export function stepOf(v: unknown, n: number): Step {
  const s = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  const verbs = s ? (['click', 'type', 'key', 'snapshot', 'fill'] as const).filter((k) => k in s) : [];
  if (!s || verbs.length !== 1)
    throw new Error(`Step ${n} isn't a step: one of click, type, key, fill or snapshot.`);
  const verb = verbs[0]!;
  if (typeof s[verb] !== 'string' || s[verb] === '') throw new Error(`Step ${n}'s ${verb} needs words.`);
  if (s.role !== undefined && !isRole(s.role))
    throw new Error(`Step ${n} names a role Rehearse doesn't know: ${String(s.role)}.`);
  if (s.literal !== undefined && (verb !== 'fill' || typeof s.literal !== 'boolean'))
    throw new Error(`Step ${n}'s literal is true or false, on a fill step.`);
  if (verb === 'key' && !isKey(s.key))
    throw new Error(
      `Step ${n} presses a key Rehearse doesn't know: name it as Playwright does, such as Enter or Meta+k.`,
    );
  const extra = Object.keys(s).filter(
    (k) => k !== verb && k !== 'role' && !(verb === 'fill' && (k === 'with' || k === 'literal')),
  );
  if (extra.length) throw new Error(`Step ${n} has more than its ${verb}: ${extra.join(', ')}.`);
  return s as Step;
}

export const STEP_FLAGS: Readonly<Record<Verb, readonly string[]>> = {
  start: ['service', 'piece', 'world', 'as', 'on', 'start', 'scheme'],
  click: ['name', 'role'],
  type: [],
  key: [],
  fill: ['name', 'role', 'with'],
  snapshot: ['name', 'role'],
  screenshot: [],
  record: [],
  stop: [],
};

export const STEP_WORDS: Readonly<Record<Verb, string | null>> = {
  start: null,
  click: null,
  type: 'text',
  key: 'key',
  fill: null,
  snapshot: null,
  screenshot: 'file',
  record: 'file',
  stop: null,
};

export type Parsed =
  | { ok: true; command: Command; json: boolean; options: Record<string, string> }
  | { ok: false; says: string };

export function parseDrive(argv: readonly string[]): Parsed {
  const [verb, ...rest] = argv;
  if (verb === undefined || verb.startsWith('--'))
    return { ok: false, says: `Name a drive command: ${VERBS.join(', ')}.` };
  if (!(VERBS as readonly string[]).includes(verb))
    return { ok: false, says: `Drive has no ${verb} command: ${VERBS.join(', ')}.` };
  const v = verb as Verb;
  const positional: string[] = [];
  const options: Record<string, string> = {};
  let json = false;
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i]!;
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const eq = arg.indexOf('=');
    const flag = arg.slice(2, eq === -1 ? undefined : eq);
    if (flag === 'json' && eq === -1) {
      json = true;
      continue;
    }
    if (flag === 'manifest') {
      i += eq === -1 ? 1 : 0;
      continue;
    }
    if (!STEP_FLAGS[v].includes(flag)) return { ok: false, says: `Drive's ${v} takes no --${flag}.` };
    const value = eq === -1 ? rest[++i] : arg.slice(eq + 1);
    if (!value || value.startsWith('--')) return { ok: false, says: `Give \`--${flag}\` a value.` };
    options[flag] = value;
  }
  const role = options.role ?? null;
  if (role !== null && !isRole(role)) return { ok: false, says: `Drive knows no ${role} role.` };
  if (options.scheme !== undefined && options.scheme !== 'light' && options.scheme !== 'dark')
    return { ok: false, says: '`--scheme` is light or dark.' };
  if (role !== null && !options.name)
    return { ok: false, says: '`--role` narrows `--name`: give the name too.' };
  const one = positional.length === 1 ? positional[0]! : null;
  if (positional.length > 1 || (positional.length === 1 && STEP_WORDS[v] === null))
    return { ok: false, says: `Drive's ${v} takes nothing more.` };
  const r = role as Role | null;
  switch (v) {
    case 'start':
      return { ok: true, command: { command: 'start' }, json, options };
    case 'click':
      return options.name
        ? { ok: true, command: { command: 'click', name: options.name, role: r }, json, options }
        : { ok: false, says: 'Give `click` the element’s accessible name: `--name "Save"`.' };
    case 'fill':
      return options.name && options.with !== undefined
        ? {
            ok: true,
            command: { command: 'fill', name: options.name, role: r, text: options.with },
            json,
            options,
          }
        : {
            ok: false,
            says: 'Give `fill` the field’s accessible name and what to put in it: `--name "Email" --with "a@b.test"`.',
          };
    case 'snapshot':
      return {
        ok: true,
        command: { command: 'snapshot', name: options.name ?? null, role: r },
        json,
        options,
      };
    case 'type':
      return one
        ? { ok: true, command: { command: 'type', text: one }, json, options }
        : { ok: false, says: 'Give `type` its text.' };
    case 'key':
      if (!one) return { ok: false, says: 'Give `key` the key to press.' };
      return isKey(one)
        ? { ok: true, command: { command: 'key', key: one }, json, options }
        : {
            ok: false,
            says: `Drive can't press ${one}: name it as Playwright does, such as Enter or Meta+k.`,
          };
    case 'screenshot':
    case 'record': {
      const ext = v === 'screenshot' ? '.png' : '.webm';
      if (!one) return { ok: false, says: `Give \`${v}\` its file.` };
      return one.toLowerCase().endsWith(ext)
        ? { ok: true, command: { command: v, file: one }, json, options }
        : { ok: false, says: `\`${v}\` saves a ${ext} file: name it so.` };
    }
    case 'stop':
      return { ok: true, command: { command: 'stop' }, json, options };
  }
}

export function driveArgv(c: Command): string[] {
  const role = (r: Role | null): string[] => (r ? ['--role', r] : []);
  switch (c.command) {
    case 'click':
      return ['click', '--name', c.name, ...role(c.role)];
    case 'snapshot':
      return ['snapshot', ...(c.name ? ['--name', c.name] : []), ...role(c.role)];
    case 'type':
      return ['type', c.text];
    case 'key':
      return ['key', c.key];
    case 'fill':
      return ['fill', '--name', c.name, ...role(c.role), '--with', c.text];
    case 'screenshot':
    case 'record':
      return [c.command, c.file];
    case 'start':
    case 'stop':
      return [c.command];
  }
}

export function resultText(r: DriveResult): string {
  if (!r.ok) return `${r.says}\n`;
  if (r.tree !== null) return r.tree.endsWith('\n') ? r.tree : `${r.tree}\n`;
  if (r.file !== null) return `Saved ${r.file}.\n`;
  return r.said ? `${r.said}\n` : '';
}
