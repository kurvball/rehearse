import type { Command } from './command.ts';
import { GLOBAL_VALUED } from './command.ts';
import { synopsis, synopsisOf, type Flag } from './synopsis.ts';
import type { Annotations, JsonSchema, Tool } from '../mcp/index.ts';
import type { SchemaName } from '../schema.ts';

export const camelCase = (name: string): string =>
  name.replace(/[^a-z0-9]+([a-z0-9])/g, (_, c: string) => c.toUpperCase());

interface Option {
  key: string;
  flag: string;
  bare: boolean;
  schema: JsonSchema;
}

interface Positional {
  key: string;
  schema: JsonSchema;
  required: boolean;
}

const GLOBAL_FLAGS: Readonly<Record<(typeof GLOBAL_VALUED)[number], Flag>> = {
  manifest: { name: 'manifest', value: '<file>', repeatable: false },
};

const fallbackOf = (name: string): Flag =>
  (GLOBAL_FLAGS as Readonly<Record<string, Flag>>)[name] ?? { name, value: null, repeatable: false };

function valueOf(value: string | null): JsonSchema {
  if (value === '<n>') return { type: 'integer' };
  if (value && !value.startsWith('<')) return { enum: value.split('|') };
  return { type: 'string', minLength: 1 };
}

function optionOf(flag: Flag, valued: boolean, description: string): Option {
  const one = valueOf(flag.value);
  const schema = !valued ? { type: 'boolean' } : flag.repeatable ? { type: 'array', items: one } : one;
  return { key: camelCase(flag.name), flag: flag.name, bare: !valued, schema: { ...schema, description } };
}

const shownOf = (flag: Flag, valued: boolean) =>
  `--${flag.name}${valued ? ` ${flag.value ?? '<value>'}` : ''}${flag.repeatable ? ', repeatable' : ''}`;

function inputSchemaOf(options: readonly Option[], words: readonly Positional[]): Tool['inputSchema'] {
  const properties: Record<string, JsonSchema> = {};
  for (const x of [...words, ...options]) {
    if (x.key in properties) throw new Error(`Two arguments would be named ${x.key}.`);
    properties[x.key] = x.schema;
  }
  const required = words.filter((w) => w.required).map((w) => w.key);
  return { type: 'object', properties, ...(required.length && { required }), additionalProperties: false };
}

function flagsOf(options: readonly Option[], args: Readonly<Record<string, unknown>>): string[] {
  return options.flatMap((o) => {
    const given = args[o.key];
    if (given === undefined || given === false) return [];
    if (o.bare) return [`--${o.flag}`];
    return [given].flat().map((value) => `--${o.flag}=${String(value)}`);
  });
}

const describedAs = (command: Command, output: SchemaName) =>
  `${command.summary} It answers with what \`rehearse ${command.name}${command.steps ? ' <step>' : ''} --json\` prints: the ${output} object of schema/v1/${output}.schema.json.`;

export interface ToolChoices {
  output: SchemaName;
  annotations: Annotations;
  notArguments?: readonly string[];
}

export function toolOf(command: Command, choices: ToolChoices): Tool {
  const { flags, words } = synopsisOf(command.usage, command.spec.valued);
  const valued = [...command.spec.valued, ...GLOBAL_VALUED];
  const options = [...command.spec.valued, ...command.spec.bare, ...GLOBAL_VALUED]
    .filter((name) => !choices.notArguments?.includes(name))
    .map((name) => {
      const flag = flags.find((f) => f.name === name) ?? fallbackOf(name);
      return optionOf(flag, valued.includes(name), shownOf(flag, valued.includes(name)));
    });
  const positional = words.map((w) => ({
    key: camelCase(w.name),
    required: !w.optional,
    schema: w.repeating
      ? { type: 'array', items: { type: 'string', minLength: 1 }, description: w.shown }
      : { type: 'string', minLength: 1, description: w.shown },
  }));
  return {
    name: command.name,
    description: describedAs(command, choices.output),
    inputSchema: inputSchemaOf(options, positional),
    output: choices.output,
    annotations: choices.annotations,
    failsWhenNotOk: false,
    argvOf(args) {
      const given = positional.flatMap((p) => (args[p.key] === undefined ? [] : [args[p.key]].flat()));
      return [
        command.name,
        ...flagsOf(options, args),
        '--json',
        ...(given.length ? ['--', ...given.map(String)] : []),
      ];
    },
  };
}

export function stepsToolOf(command: Command, choices: ToolChoices): Tool {
  if (!command.steps) throw new Error(`rehearse ${command.name} takes no steps.`);
  const { verbs, flags, words } = command.steps;
  const shapes = command.usage
    .split('\n')
    .filter((line) => new RegExp(`^\\s+rehearse ${command.name} [a-z]`).test(line))
    .flatMap((line) => synopsis(line.trim().replace(/\s{2,}.*$/, ''), () => true).flags);
  const takenBy = (pick: (verb: string) => boolean) =>
    verbs
      .filter(pick)
      .map((v) => `\`${v}\``)
      .join(', ');
  const options = [...new Set([...verbs.flatMap((v) => flags[v] ?? []), ...GLOBAL_VALUED])].map((name) => {
    const flag = shapes.find((f) => f.name === name) ?? fallbackOf(name);
    const steps = takenBy((v) => (flags[v] ?? []).includes(name));
    return optionOf(flag, true, `${shownOf(flag, true)}${steps ? `, for ${steps}` : ''}`);
  });
  const wordNames = [...new Set(verbs.map((v) => words[v] ?? null).filter((w): w is string => w !== null))];
  const positional = [
    {
      key: 'step',
      required: true,
      schema: { enum: [...verbs], description: `The step, as in rehearse ${command.name} <step>.` },
    },
    ...wordNames.map((word) => ({
      key: camelCase(word),
      required: false,
      schema: {
        type: 'string',
        description: `<${word}>, for ${takenBy((v) => words[v] === word)}`,
      },
    })),
  ];
  return {
    name: command.name,
    description: describedAs(command, choices.output),
    inputSchema: inputSchemaOf(options, positional),
    output: choices.output,
    annotations: choices.annotations,
    failsWhenNotOk: true,
    argvOf(args) {
      const given = wordNames.flatMap((w) =>
        args[camelCase(w)] === undefined ? [] : [String(args[camelCase(w)])],
      );
      return [command.name, String(args.step), ...given, ...flagsOf(options, args), '--json'];
    },
  };
}
