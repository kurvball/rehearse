import { usage } from './errors.ts';

export interface Args {
  positional: string[];
  values: Map<string, string[]>;
  flags: Set<string>;
}

export interface ArgSpec {
  valued: readonly string[];
  bare: readonly string[];
}

export function parseArgs(argv: readonly string[], spec: ArgSpec, command: string): Args {
  const positional: string[] = [];
  const values = new Map<string, string[]>();
  const flags = new Set<string>();
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--') {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (!arg.startsWith('--') || arg === '--') {
      positional.push(arg);
      continue;
    }
    const equals = arg.indexOf('=');
    const name = arg.slice(2, equals === -1 ? undefined : equals);
    if (spec.bare.includes(name)) {
      if (equals !== -1) throw usage(`\`--${name}\` takes no value.`);
      flags.add(name);
      continue;
    }
    if (!spec.valued.includes(name)) {
      const known = [...spec.valued, ...spec.bare].map((f) => `--${f}`);
      throw usage(
        `rehearse ${command} takes no \`--${name}\`.${known.length ? ` It takes ${known.join(', ')}.` : ''}`,
      );
    }
    let value: string | undefined;
    if (equals !== -1) value = arg.slice(equals + 1);
    else {
      i += 1;
      value = argv[i];
    }
    if (value === undefined || value === '' || (equals === -1 && value.startsWith('--')))
      throw usage(`Give \`--${name}\` a value.`);
    values.set(name, [...(values.get(name) ?? []), value]);
  }
  return { positional, values, flags };
}

export const one = (args: Args, name: string): string | null => args.values.get(name)?.at(-1) ?? null;
export const many = (args: Args, name: string): string[] => args.values.get(name) ?? [];
