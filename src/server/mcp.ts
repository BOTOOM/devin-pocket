import type http from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import * as z from 'zod/v4';
import type { MachineAgent, MachineApiScope } from '../shared/machine-api.js';
import type { AgentAuthStore } from './agent-auth.js';
import { type MachineApi, MachineApiError } from './machine-api.js';
import { VERSION } from './paths.js';

const MAX_WAIT_MS = 120_000;

function result(data: Record<string, unknown>) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  };
}

function jsonError(res: http.ServerResponse, status: number, message: string): void {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }));
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** MCP facade over the same scoped machine service operations as /api/v1. */
export class PocketMcpServer {
  constructor(private deps: { machineApi: MachineApi; agentAuth: AgentAuthStore }) {}

  private token(req: http.IncomingMessage): string | undefined {
    return req.headers.authorization?.match(/^Bearer (dpa_[\w-]{43})$/)?.[1];
  }

  private serverFor(token: string): McpServer {
    const api = this.deps.machineApi;
    const scoped = (scope: MachineApiScope): MachineAgent => {
      const current = this.deps.agentAuth.authenticate(token, false);
      if (!current) throw new MachineApiError(401, 'unauthorized', 'machine token was revoked');
      api.requireScope(current, scope);
      return current;
    };
    const server = new McpServer(
      { name: 'devin-pocket', version: VERSION },
      {
        instructions:
          'Use these tools to inspect Devin sessions in devin-pocket, send asynchronous prompts, wait for runs, read transcripts and cancel turns. Prompts are text-only; permission requests must be approved by a human in the Pocket UI. Session creation and mode changes are limited by the server machine policy.',
      },
    );

    server.registerTool(
      'pocket_list_sessions',
      {
        description:
          'List Devin sessions known to devin-pocket, including open/loading/turn state.',
        annotations: { readOnlyHint: true },
      },
      async () => {
        scoped('sessions:read');
        return result({ sessions: await api.listSessions() });
      },
    );

    server.registerTool(
      'pocket_create_session',
      {
        description: 'Create and open a Devin session in a workspace directory.',
        inputSchema: {
          cwd: z.string().min(1).max(4096).describe('Absolute workspace path'),
          mode: z
            .string()
            .min(1)
            .max(80)
            .optional()
            .describe('Optional session mode id, if enabled by the server machine policy'),
        },
      },
      async ({ cwd, mode }) => {
        scoped('sessions:write');
        return result({ session: await api.createSession(cwd, mode) });
      },
    );

    server.registerTool(
      'pocket_open_session',
      {
        description: 'Open/load an existing Devin session in its workspace directory.',
        inputSchema: {
          sessionId: z.string().min(1),
          cwd: z.string().min(1).max(4096).describe('Absolute workspace path'),
        },
      },
      async ({ sessionId, cwd }) => {
        scoped('sessions:write');
        return result({ session: await api.openSession(sessionId, cwd) });
      },
    );

    server.registerTool(
      'pocket_set_mode',
      {
        description:
          'Change the mode of an open session when allowed by the server machine policy. Read session.modes/currentMode first.',
        inputSchema: {
          sessionId: z.string().min(1),
          mode: z.string().min(1).max(80).describe('Mode id offered by the session'),
        },
      },
      async ({ sessionId, mode }) => {
        scoped('sessions:write');
        return result({ session: await api.setSessionMode(sessionId, mode) });
      },
    );

    server.registerTool(
      'pocket_send_message',
      {
        description:
          'Send a text prompt to an open session. Returns immediately with an asynchronous run; use pocket_wait_run to wait for completion.',
        inputSchema: {
          sessionId: z.string().min(1),
          text: z.string().min(1).max(20000),
          clientRequestId: z.string().min(1).max(128).optional(),
        },
      },
      async ({ sessionId, text, clientRequestId }) => {
        const current = scoped('prompts:write');
        const started = api.startPrompt(current, sessionId, {
          text,
          ...(clientRequestId ? { clientRequestId } : {}),
        });
        return result({ run: started.run, created: started.created });
      },
    );

    server.registerTool(
      'pocket_wait_run',
      {
        description:
          'Wait up to timeoutMs (maximum 120000) for a run to leave running/awaitingPermission/awaitingInput. Returns the latest run state even on timeout.',
        inputSchema: {
          runId: z.string().min(1),
          timeoutMs: z.number().int().min(0).max(MAX_WAIT_MS).optional(),
        },
        annotations: { readOnlyHint: true },
      },
      async ({ runId, timeoutMs }) => {
        scoped('sessions:read');
        const deadline = Date.now() + (timeoutMs ?? 30_000);
        let run = api.getRun(runId);
        while (
          (run.status === 'running' ||
            run.status === 'awaitingPermission' ||
            run.status === 'awaitingInput') &&
          Date.now() < deadline
        ) {
          const remaining = deadline - Date.now();
          if (remaining <= 0) break;
          await sleep(Math.min(500, remaining));
          run = api.getRun(runId);
        }
        return result({ run });
      },
    );

    server.registerTool(
      'pocket_get_events',
      {
        description:
          'Read incremental session events after a sequence number. Keep the latest returned seq for the next call.',
        inputSchema: {
          sessionId: z.string().min(1),
          afterSeq: z.number().int().min(0).optional(),
          limit: z.number().int().min(1).max(200).optional(),
        },
        annotations: { readOnlyHint: true },
      },
      async ({ sessionId, afterSeq, limit }) => {
        scoped('sessions:read');
        return result(api.events(sessionId, afterSeq ?? 0, limit ?? 100));
      },
    );

    server.registerTool(
      'pocket_get_transcript',
      {
        description:
          'Read a machine-friendly transcript for an open session: user/assistant text, thoughts, tools, output, locations and diffs.',
        inputSchema: { sessionId: z.string().min(1) },
        annotations: { readOnlyHint: true },
      },
      async ({ sessionId }) => {
        scoped('sessions:read');
        return result(api.transcript(sessionId));
      },
    );

    server.registerTool(
      'pocket_cancel',
      {
        description: 'Cancel the active turn in a session.',
        inputSchema: { sessionId: z.string().min(1) },
      },
      async ({ sessionId }) => {
        scoped('sessions:write');
        const run = await api.cancelSession(sessionId);
        return result({ ok: true, ...(run ? { run } : {}) });
      },
    );

    return server;
  }

  async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (req.method !== 'POST') {
      jsonError(res, 405, 'Method not allowed; use POST for this stateless MCP endpoint');
      return;
    }
    const token = this.token(req);
    let agent: MachineAgent | undefined;
    try {
      agent = token ? this.deps.agentAuth.authenticate(token) : undefined;
    } catch (error) {
      jsonError(res, 500, (error as Error).message);
      return;
    }
    if (!token || !agent) {
      jsonError(res, 401, 'valid machine bearer token required');
      return;
    }

    const server = this.serverFor(token);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
      maxRequestBodySize: 64 * 1024,
    });
    try {
      await server.connect(transport);
      res.on('close', () => {
        void transport.close().catch(() => {});
        void server.close().catch(() => {});
      });
      await transport.handleRequest(req, res);
    } catch (error) {
      if (!res.headersSent) jsonError(res, 500, (error as Error).message);
    }
  }
}
