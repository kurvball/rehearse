import { spawn } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { LATEST_PROTOCOL_VERSION, type CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { afterEach, describe, expect, it } from 'vitest';
import { camelCase, COMMANDS, synopsisOf, TOOLS } from '../src/commands/index.ts';
import type { Comparison } from '../src/compare/index.ts';
import { CLI_FILE, outputSchemaOf, rehearseServer } from '../src/mcp/index.ts';
import type { SchemaName } from '../src/schema.ts';
import { VERSION } from '../src/version.ts';
import { cli, meets, scratch, shop } from './helpers.ts';

const CALLS = 'packages/api/items.hurl';
const LONG = { timeout: 170_000, resetTimeoutOnProgress: true };

const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

async function connected(cwd: string, heartbeatMs?: number) {
  const said: string[] = [];
  const { server, idle } = rehearseServer(TOOLS, {
    cwd,
    env: { ...process.env, REHEARSE_MANIFEST: '' },
    log: (line) => void said.push(line),
    ...(heartbeatMs !== undefined && { heartbeatMs }),
  });
  const [forServer, forClient] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'rehearse-test', version: '0.0.0' });
  await server.connect(forServer);
  await client.connect(forClient);
  await client.listTools();
  const close = async () => {
    await client.close();
    await idle();
  };
  closers.push(close);
  return { client, idle, said };
}

const call = (
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
  options: Parameters<Client['callTool']>[2] = {},
) => client.callTool({ name, arguments: args }, undefined, options) as Promise<CallToolResult>;

function answered(result: CallToolResult, schema: SchemaName): unknown {
  expect(result.content).toHaveLength(1);
  const text = (result.content[0] as { type: string; text: string }).text;
  expect(text).not.toContain('\n');
  expect(JSON.parse(text)).toEqual(result.structuredContent);
  meets(schema, result.structuredContent);
  return result.structuredContent;
}

function refusedWith(result: CallToolResult, code: string): { says: string } {
  expect(result.isError).toBe(true);
  expect(result.structuredContent).toBeUndefined();
  const json = JSON.parse((result.content[0] as { text: string }).text) as {
    error: { code: string; says: string };
  };
  meets('error', json);
  expect(json.error.code).toBe(code);
  return json.error;
}

const withoutTimes = (json: unknown): unknown =>
  JSON.parse(
    JSON.stringify(json, (key, value: unknown) =>
      key === 'ms' || key === 'observations' ? undefined : value,
    ),
  );

const NOT_ARGUMENTS = ['format', 'gate', 'preview'];
describe('the tools rehearse mcp serves', () => {
  it('mirror the commands: their words and options as arguments, their schema as output', async () => {
    const { client } = await connected(scratch());
    expect(client.getServerVersion()).toEqual({ name: 'rehearse', version: VERSION });
    expect(client.getInstructions()).toContain('SKILL.md');
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual([
      'list',
      'compare',
      'drive',
      'announce',
      'answer',
      'try',
      'stage',
    ]);
    const schemaOf = {
      list: 'list',
      compare: 'comparison',
      drive: 'drive',
      announce: 'announce',
      answer: 'try',
      try: 'try-events',
      stage: 'stage-state',
    } as const;
    for (const tool of tools) {
      const name = tool.name as keyof typeof schemaOf;
      expect(tool.outputSchema).toEqual(outputSchemaOf(schemaOf[name]));
      expect(JSON.stringify(tool.outputSchema)).not.toContain('$ref');
      expect(tool.outputSchema).toMatchObject({
        $id: `https://rehearse.kurvball.ca/schema/v1/${schemaOf[name]}.schema.json`,
        type: 'object',
      });
      expect(tool.description).toContain(`schema/v1/${schemaOf[name]}.schema.json`);
      const keys = Object.keys(tool.inputSchema.properties ?? {});
      for (const never of ['json', 'help', ...NOT_ARGUMENTS]) expect(keys).not.toContain(never);
      const command = COMMANDS.find((c) => c.name === tool.name)!;
      const expected = command.steps
        ? [
            'step',
            ...new Set(
              command.steps.verbs.map((v) => command.steps!.words[v]).filter((w): w is string => !!w),
            ),
            ...new Set(command.steps.verbs.flatMap((v) => command.steps!.flags[v] ?? [])),
            'manifest',
          ].map(camelCase)
        : [
            ...synopsisOf(command.usage, command.spec.valued).words.map((w) => w.name),
            ...[...command.spec.valued, ...command.spec.bare, 'manifest'].filter(
              (f) => !NOT_ARGUMENTS.includes(f),
            ),
          ].map(camelCase);
      expect(new Set(keys)).toEqual(new Set(expected));
    }
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    expect(byName.compare!.inputSchema.properties).toMatchObject({
      scenario: { type: 'array' },
      announceFrom: { enum: ['changesets'] },
      said: { type: 'array', items: { type: 'string' } },
      parallel: { type: 'integer' },
      fresh: { type: 'boolean' },
    });
    expect(byName.drive!.inputSchema).toMatchObject({
      required: ['step'],
      properties: { scheme: { enum: ['light', 'dark'] } },
    });
    expect(byName.list!.annotations).toMatchObject({ readOnlyHint: true });
    expect(byName.compare!.annotations).toMatchObject({ readOnlyHint: false, idempotentHint: true });
    expect(byName.announce!.annotations).toMatchObject({ readOnlyHint: false, idempotentHint: true });
    expect(byName.drive!.annotations).toMatchObject({ readOnlyHint: false, idempotentHint: false });
    expect(byName.answer!.inputSchema).toMatchObject({
      required: ['scenario'],
      properties: {
        works: { type: 'boolean' },
        by: { type: 'string' },
        mode: { enum: ['base', 'head', 'diff'] },
      },
    });
    expect(byName.answer!.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
    });
    expect(byName.try!.inputSchema).toMatchObject({
      required: ['step'],
      properties: {
        step: { enum: ['start', 'events', 'point', 'stop'] },
        scenario: { type: 'string' },
        side: { type: 'string' },
        since: { type: 'integer' },
        wait: { type: 'integer' },
      },
    });
    expect(byName.try!.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
    });
  });

  it('refuse what the command refuses, and arguments their schema doesn’t allow, with usage', async () => {
    const { client } = await connected(scratch());
    refusedWith(await call(client, 'list'), 'no_manifest');
    expect(refusedWith(await call(client, 'compare', { bogus: true }), 'usage').says).toMatch(
      /^The compare tool takes no “bogus”\. It takes scenario, base, head, /,
    );
    expect(refusedWith(await call(client, 'compare', { parallel: 'two' }), 'usage').says).toBe(
      "The compare tool's parallel should be integer.",
    );
    expect(refusedWith(await call(client, 'announce', { format: 'changeset' }), 'usage').says).toMatch(
      /no “format”/,
    );
    expect(refusedWith(await call(client, 'drive', {}), 'usage').says).toBe('The drive tool needs “step”.');
    expect(refusedWith(await call(client, 'up'), 'usage').says).toBe(
      'Rehearse has no tool “up”. It has list, compare, drive, announce, answer, try, stage.',
    );
  });
});

describe('each tool answers as its command does', () => {
  it('list, with and without what a change reaches', async () => {
    const dir = shop();
    const { client } = await connected(dir);
    const all = await call(client, 'list');
    expect(all.isError).toBe(false);
    expect(answered(all, 'list')).toEqual((await cli(dir, 'list', '--json')).json);
    const reached = await call(client, 'list', { affected: true, file: ['packages/api/server.mjs'] });
    expect(answered(reached, 'list')).toEqual(
      (await cli(dir, 'list', '--affected', 'packages/api/server.mjs', '--json')).json,
    );
    const refused = await call(client, 'compare', { parallel: 0 });
    expect(refusedWith(refused, 'usage').says).toBe('--parallel takes a whole number, 1 or more, not “0”.');
  });

  it('drive: a step that failed is an error, and one done is not', async () => {
    const dir = scratch({ 'rehearse.yaml': 'base: main\n' });
    const { client } = await connected(dir);
    const stop = await call(client, 'drive', { step: 'stop' });
    expect(stop.isError).toBe(false);
    expect(withoutTimes(answered(stop, 'drive'))).toEqual(
      withoutTimes((await cli(dir, 'drive', 'stop', '--json')).json),
    );
    const click = await call(client, 'drive', { step: 'click', name: 'Save' });
    expect(click.isError).toBe(true);
    expect(answered(click, 'drive')).toMatchObject({ ok: false, command: 'click', failure: 'not_running' });
    const key = await call(client, 'drive', { step: 'key', key: 'Ctrl+k' });
    expect(key.isError).toBe(true);
    expect(withoutTimes(answered(key, 'drive'))).toEqual(
      withoutTimes((await cli(dir, 'drive', 'key', 'Ctrl+k', '--json')).json),
    );
  });

  it('compare and announce: a comparison that isn’t ok is an answer, with progress on the way', async () => {
    const dir = shop();
    const { client, said } = await connected(dir, 100);
    const messages: string[] = [];
    const first = await call(
      client,
      'compare',
      { base: 'main' },
      {
        ...LONG,
        onprogress: (p) => void messages.push(p.message ?? ''),
      },
    );
    expect(first.isError).toBe(false);
    expect(answered(first, 'comparison')).toMatchObject({ ok: false });
    expect(messages.some((m) => m.startsWith('Checking out main'))).toBe(true);
    expect(messages.some((m) => /^Still working, \d+ s in\.$/.test(m))).toBe(true);
    expect(said.some((line) => line.startsWith('Checking out main'))).toBe(true);

    const fromTheCli = (
      await cli(dir, 'compare', '--base', 'main', '--said', CALLS + '#The shop names itself', '--json')
    ).json as Comparison;
    const fromTheTool = await call(
      client,
      'compare',
      { base: 'main', said: [`${CALLS}#The shop names itself`] },
      LONG,
    );
    expect(fromTheCli.ok).toBe(false);
    expect(withoutTimes(answered(fromTheTool, 'comparison'))).toEqual(withoutTimes(fromTheCli));

    const draft = await call(client, 'announce', { draft: true, base: 'main' }, LONG);
    expect(draft.isError).toBe(false);
    expect(answered(draft, 'announce')).toEqual(
      (await cli(dir, 'announce', '--draft', '--base', 'main', '--json')).json,
    );
    const now = await call(client, 'announce', { said: ['packages/report/**'] });
    expect(answered(now, 'announce')).toEqual({
      v: 1,
      changes: [{ scenario: 'packages/report/**', why: 'Said on the command line.' }],
    });

    const given = await call(client, 'answer', {
      scenario: `${CALLS}#The count is right`,
      doesnt: true,
      by: 'agent:Lead',
      for: 'Robin',
      note: 'Skips the cheap items.',
    });
    expect(given.isError).toBe(false);
    expect(answered(given, 'try')).toMatchObject({
      scenario: `${CALLS}#The count is right`,
      works: false,
      speaker: { kind: 'agent', name: 'Lead', onBehalfOf: 'Robin' },
      verdict: 'fails',
    });
    refusedWith(
      await call(client, 'answer', { scenario: `${CALLS}#The count is right`, works: true }),
      'usage',
    );
    refusedWith(await call(client, 'try', { step: 'events', since: 0 }), 'no_try');
    refusedWith(await call(client, 'try', { step: 'point', side: 'left' }), 'usage');

    const up = await call(client, 'stage', { step: 'start', base: 'main' });
    expect(up.isError).toBe(false);
    const stage = answered(up, 'stage-state') as { stage: { url: string } };
    expect(stage).toMatchObject({ step: 'start', running: true, stage: { base: 'main', head: null } });
    try {
      expect(answered(await call(client, 'stage', { step: 'status' }), 'stage-state')).toMatchObject({
        running: true,
        stage: stage.stage,
      });
      refusedWith(await call(client, 'stage', { step: 'start' }), 'usage');
    } finally {
      expect(answered(await call(client, 'stage', { step: 'stop' }), 'stage-state')).toMatchObject({
        running: false,
        stage: stage.stage,
      });
    }
  }, 400_000);

  it('a cancelled compare stops what it brought up, as Ctrl-C does', async () => {
    const dir = shop();
    const { client, idle, said } = await connected(dir);
    const stop = new AbortController();
    const cancelled = call(
      client,
      'compare',
      { base: 'main' },
      {
        ...LONG,
        signal: stop.signal,
        onprogress: (p) => {
          if (/ is ready at /.test(p.message ?? '')) stop.abort();
        },
      },
    );
    await expect(cancelled).rejects.toThrow();
    await idle();
    expect(said).toContain('Stopping what Rehearse brought up (SIGINT).');
    const services = (await cli(dir, 'services', '--json')).json as { services: { running: unknown[] }[] };
    expect(services.services.flatMap((s) => s.running)).toEqual([]);
  }, 200_000);
});

describe('rehearse mcp, started the way a client starts it', () => {
  it('answers over stdio, writes nothing but the protocol on stdout, and ends when stdin closes', async () => {
    const dir = shop();
    const server = spawn(process.execPath, [CLI_FILE, 'mcp'], {
      cwd: dir,
      env: { ...process.env, REHEARSE_MANIFEST: '' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const ended = new Promise<number | null>((resolve) => server.on('close', (code) => resolve(code)));
    let out = '';
    const waiting = new Map<number, (answer: unknown) => void>();
    server.stdout.setEncoding('utf8').on('data', (d: string) => {
      out += d;
      for (const line of out.split('\n').filter(Boolean)) {
        const id = (JSON.parse(line) as { id?: number }).id;
        if (id !== undefined) waiting.get(id)?.(JSON.parse(line));
      }
    });
    const ask = (id: number, method: string, params: object = {}) =>
      new Promise<unknown>((resolve) => {
        waiting.set(id, resolve);
        server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      });
    const initialized = (await ask(1, 'initialize', {
      protocolVersion: LATEST_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'rehearse-smoke', version: '0.0.0' },
    })) as { result: { serverInfo: unknown } };
    expect(initialized.result.serverInfo).toEqual({ name: 'rehearse', version: VERSION });
    server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    const listed = (await ask(2, 'tools/list')) as { result: { tools: { name: string }[] } };
    expect(listed.result.tools.map((t) => t.name)).toEqual([
      'list',
      'compare',
      'drive',
      'announce',
      'answer',
      'try',
      'stage',
    ]);
    const answer = (await ask(3, 'tools/call', { name: 'list', arguments: {} })) as {
      result: CallToolResult;
    };
    expect(answer.result.isError).toBe(false);
    expect(answer.result.structuredContent).toEqual((await cli(dir, 'list', '--json')).json);
    server.stdin.end();
    expect(await ended).toBe(0);
    const lines = out.split('\n');
    expect(lines.at(-1)).toBe('');
    expect(lines.slice(0, -1).map((line) => JSON.parse(line) as { id: number; jsonrpc: string })).toEqual([
      expect.objectContaining({ jsonrpc: '2.0', id: 1 }),
      expect.objectContaining({ jsonrpc: '2.0', id: 2 }),
      expect.objectContaining({ jsonrpc: '2.0', id: 3 }),
    ]);
  });
});
