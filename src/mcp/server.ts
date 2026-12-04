import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type CallToolResult,
  type ServerNotification,
} from '@modelcontextprotocol/sdk/types.js';
import { errorJson, RehearseError, usage } from '../errors.ts';
import { explain, validate } from '../schema.ts';
import { VERSION } from '../version.ts';
import { runCommandLine, type Ran } from './call.ts';
import { outputSchemaOf } from './output.ts';
import type { Tool } from './tool.ts';

export interface ServeOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
  log(line: string): void;
  heartbeatMs?: number;
}

export const INSTRUCTIONS =
  "Rehearse runs a repository's scenarios on the base and on the head and compares them, so you can see what a change changes before it ships. Each tool is a rehearse command and answers with what that command prints with --json. The rehearse skill (skill/rehearse/SKILL.md in the package, or https://rehearse.kurvball.ca/SKILL.md) teaches the loop: list what a change reaches, compare, announce what you meant to change, drive the product step by step.";

export const HEARTBEAT_MS = 5_000;

interface Extra {
  signal: AbortSignal;
  _meta?: { progressToken?: string | number };
  sendNotification(notification: ServerNotification): Promise<void>;
}

const asText = (json: unknown) => [{ type: 'text' as const, text: JSON.stringify(json) }];

const refused = (error: RehearseError): CallToolResult => ({
  content: asText(errorJson(error)),
  isError: true,
});

function answerOf(tool: Tool, ran: Ran): CallToolResult {
  if (ran.json === null || typeof ran.json !== 'object')
    return refused(
      new RehearseError(
        'crashed',
        `Rehearse stopped${ran.stopped ? ' when the call was cancelled' : ''}${ran.lastWords ? `: ${ran.lastWords}` : '.'}`,
      ),
    );
  if (validate('error', ran.json).length === 0) return { content: asText(ran.json), isError: true };
  const failed = tool.failsWhenNotOk && (ran.json as { ok?: unknown }).ok === false;
  return {
    content: asText(ran.json),
    structuredContent: ran.json as Record<string, unknown>,
    isError: failed,
  };
}

const ajv = new Ajv2020({ allErrors: true, strict: false });
const validators = new WeakMap<Tool, ValidateFunction>();

function argumentsRefused(tool: Tool, args: Readonly<Record<string, unknown>>): RehearseError | null {
  const check = validators.get(tool) ?? ajv.compile(tool.inputSchema);
  validators.set(tool, check);
  if (check(args)) return null;
  const first = explain(check.errors ?? [])[0];
  if (!first) return usage(`The ${tool.name} tool can't take these arguments.`);
  if (first.at.length === 0 && first.key !== undefined)
    return usage(
      `The ${tool.name} tool takes no “${first.key}”. It takes ${Object.keys(tool.inputSchema.properties).join(', ')}.`,
    );
  if (first.at.length === 0) return usage(`The ${tool.name} tool ${first.says.replace(/^the top /, '')}`);
  return usage(`The ${tool.name} tool's ${first.says}`);
}

function progressOf(extra: Extra, o: ServeOptions): { line(text: string): void; stop(): void } {
  const { _meta: meta } = extra;
  const token = meta?.progressToken;
  const begun = Date.now();
  let sent = 0;
  let last = begun;
  const send = (message: string) => {
    if (token === undefined) return;
    sent += 1;
    last = Date.now();
    void extra
      .sendNotification({
        method: 'notifications/progress',
        params: { progressToken: token, progress: sent, message },
      })
      .catch(() => undefined);
  };
  const every = o.heartbeatMs ?? HEARTBEAT_MS;
  const heartbeat =
    token === undefined
      ? null
      : setInterval(
          () => {
            if (Date.now() - last >= every)
              send(`Still working, ${Math.round((Date.now() - begun) / 1000)} s in.`);
          },
          Math.min(every, 1_000),
        );
  return {
    line(text) {
      o.log(text);
      send(text);
    },
    stop() {
      if (heartbeat) clearInterval(heartbeat);
    },
  };
}

async function called(
  tools: readonly Tool[],
  o: ServeOptions,
  name: string,
  given: Record<string, unknown> | undefined,
  extra: Extra,
): Promise<CallToolResult> {
  const tool = tools.find((t) => t.name === name);
  if (!tool)
    return refused(usage(`Rehearse has no tool “${name}”. It has ${tools.map((t) => t.name).join(', ')}.`));
  const args = given ?? {};
  const wrong = argumentsRefused(tool, args);
  if (wrong) return refused(wrong);
  const progress = progressOf(extra, o);
  try {
    const ran = await runCommandLine(tool.argvOf(args), {
      cwd: o.cwd,
      env: o.env,
      signal: extra.signal,
      line: progress.line,
    });
    return answerOf(tool, ran);
  } finally {
    progress.stop();
  }
}

export interface Served {
  server: Server;
  idle(): Promise<void>;
}

export function rehearseServer(tools: readonly Tool[], o: ServeOptions): Served {
  const server = new Server(
    { name: 'rehearse', version: VERSION },
    { capabilities: { tools: {} }, instructions: INSTRUCTIONS },
  );
  const listed = tools.map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: t.inputSchema,
    outputSchema: outputSchemaOf(t.output),
    annotations: t.annotations,
  }));
  const calls = new Set<Promise<CallToolResult>>();
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: listed }));
  server.setRequestHandler(CallToolRequestSchema, (request, extra) => {
    const call = called(tools, o, request.params.name, request.params.arguments, extra);
    calls.add(call);
    void call.finally(() => calls.delete(call));
    return call;
  });
  return {
    server,
    async idle() {
      while (calls.size) await Promise.allSettled(calls);
    },
  };
}

class StdioThatSaysWhenItCloses extends StdioServerTransport {
  readonly closed: Promise<void>;
  private hasClosed: () => void = () => undefined;

  constructor() {
    super();
    this.closed = new Promise((resolve) => {
      this.hasClosed = resolve;
    });
  }

  override async close(): Promise<void> {
    await super.close();
    this.hasClosed();
  }
}

export async function serveOnStdio(tools: readonly Tool[], o: ServeOptions): Promise<void> {
  const { server, idle } = rehearseServer(tools, o);
  const transport = new StdioThatSaysWhenItCloses();
  const close = () => void server.close();
  process.stdin.once('end', close);
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
  await server.connect(transport);
  await transport.closed;
  await idle();
}
