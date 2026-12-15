import type http from 'node:http';
import { z } from 'zod';
import type {
  MachineAgent,
  MachineApiScope,
  MachineRun,
  MachineSession,
  MachineTranscriptItem,
} from '../shared/machine-api.js';
import type {
  ContentBlock,
  ServerMessage,
  SessionEvent,
  SessionState,
  SessionSummary,
  TranscriptItem,
} from '../shared/protocol.js';
import type { AgentAuthStore } from './agent-auth.js';
import type { SessionManager } from './sessions.js';

const MAX_JSON_BYTES = 64 * 1024;
const MAX_RUNS = 200;
const MAX_EVENT_STRING = 20_000;

export class MachineApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

async function jsonBody(req: http.IncomingMessage): Promise<unknown> {
  if (req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    throw new MachineApiError(415, 'unsupported_media_type', 'application/json required');
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_JSON_BYTES) {
        reject(new MachineApiError(413, 'request_too_large', 'request body is too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (size > MAX_JSON_BYTES) return;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new MachineApiError(400, 'invalid_json', 'invalid JSON'));
      }
    });
    req.on('error', reject);
    req.on('aborted', () => reject(new MachineApiError(400, 'aborted_request', 'aborted request')));
  });
}

function machineEvent(event: SessionEvent): SessionEvent {
  return event.type === 'childEvent' ? machineEvent(event.event) : event;
}

function truncateMachineString(value: string): string {
  if (value.length <= MAX_EVENT_STRING) return value;
  return `${value.slice(0, MAX_EVENT_STRING)}… [truncated ${value.length - MAX_EVENT_STRING} chars]`;
}

function sanitizeMachineValue(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return truncateMachineString(value);
  if (Array.isArray(value)) return value.map((item) => sanitizeMachineValue(item, depth + 1));
  if (!value || typeof value !== 'object') return value;
  if (depth > 10) return '[truncated]';
  const source = value as Record<string, unknown>;
  const copy: Record<string, unknown> = {};
  let redactedBytes = 0;
  for (const [key, entry] of Object.entries(source)) {
    const mediaData = key === 'data' && (source.type === 'image' || source.type === 'audio');
    const resourceBlob = key === 'blob' && typeof source.uri === 'string';
    if ((mediaData || resourceBlob) && typeof entry === 'string') {
      redactedBytes += entry.length;
      copy[key] = '';
    } else {
      copy[key] = sanitizeMachineValue(entry, depth + 1);
    }
  }
  if (redactedBytes) {
    const meta =
      copy._meta && typeof copy._meta === 'object' ? (copy._meta as Record<string, unknown>) : {};
    copy._meta = {
      ...meta,
      'devin-pocket/redactedPayload': true,
      'devin-pocket/redactedPayloadLength': redactedBytes,
    };
  }
  return copy;
}

function sanitizeMachineEvent(event: SessionEvent): SessionEvent {
  return sanitizeMachineValue(event) as SessionEvent;
}

function publicSession(state: SessionState | undefined, summary?: SessionSummary): MachineSession {
  return {
    sessionId: state?.sessionId ?? summary?.sessionId ?? '',
    cwd: state?.cwd ?? summary?.cwd ?? '',
    title: state?.title ?? summary?.title,
    turn: state?.turn ?? 'idle',
    open: !!state,
    loading: state?.loading ?? false,
    seq: state?.seq ?? 0,
    error: state?.error,
  };
}

function blockText(block: ContentBlock): string {
  if (block.type === 'text') return block.text;
  if (block.type === 'image') return `[image ${block.mimeType}]`;
  if (block.type === 'audio') return `[audio ${block.mimeType}]`;
  if (block.type === 'resource_link') return `[resource ${block.name}: ${block.uri}]`;
  if ('text' in block.resource) return block.resource.text;
  return `[resource ${block.resource.uri}]`;
}

function rawOutputText(rawOutput: unknown): string {
  if (rawOutput === undefined) return '';
  if (typeof rawOutput === 'string') return truncateMachineString(rawOutput);
  try {
    return truncateMachineString(JSON.stringify(rawOutput, null, 2));
  } catch {
    return '[unserializable output]';
  }
}

function machineTranscriptItem(item: TranscriptItem): MachineTranscriptItem[] {
  if (item.kind === 'user' || item.kind === 'sessionMessage') {
    return [
      {
        id: item.id,
        kind: item.kind === 'user' ? 'user' : 'sessionMessage',
        text: item.blocks.map(blockText).join(''),
        at: item.at,
      },
    ];
  }
  if (item.kind === 'agent' || item.kind === 'thought') {
    return [
      {
        id: item.id,
        kind: item.kind === 'agent' ? 'assistant' : 'thought',
        text: item.text,
        at: item.at,
        streaming: item.streaming,
      },
    ];
  }
  if (item.kind === 'tool') {
    const contentOutput = item.content
      .filter((content) => content.type === 'content')
      .map((content) => (content.type === 'content' ? blockText(content.content) : ''))
      .join('');
    const output = contentOutput || rawOutputText(item.rawOutput);
    return [
      {
        id: item.id,
        kind: 'tool',
        text: item.title,
        at: item.at,
        tool: {
          id: item.toolCallId,
          kind: item.toolKind,
          title: item.title,
          status: item.status,
          command: item.command,
          output,
          locations: item.locations.map(
            (location) => `${location.path}${location.line ? `:${location.line}` : ''}`,
          ),
          diffs: item.content.flatMap((content) =>
            content.type === 'diff'
              ? [
                  {
                    path: content.path,
                    ...(content.oldText ? { oldText: content.oldText } : {}),
                    newText: content.newText,
                  },
                ]
              : [],
          ),
        },
      },
    ];
  }
  if (item.kind === 'subagent') {
    const label = item.title ?? item.child.title ?? item.child.sessionId;
    const state = item.activity?.state ?? item.child.turn;
    return [
      {
        id: item.id,
        kind: 'subagent',
        text: `${label} (${state})`,
        at: item.at,
      },
    ];
  }
  return [
    {
      id: item.id,
      kind: 'system',
      text: item.text,
      at: item.at,
    },
  ];
}

function machineTranscript(state: SessionState): MachineTranscriptItem[] {
  return state.items.flatMap(machineTranscriptItem);
}

/** Tracks asynchronous machine prompts. Runs are intentionally in-memory. */
class MachineRunManager {
  private runs = new Map<string, MachineRun>();
  private activeBySession = new Map<string, string>();
  private idempotency = new Map<string, string>();
  private idempotencyByRun = new Map<string, string>();
  private humanRequests = new Map<string, Map<string, 'permission' | 'input'>>();
  private unsubscribe: () => void;

  constructor(private sessions: SessionManager) {
    this.unsubscribe = sessions.onEvent((message) => this.onServerMessage(message));
  }

  close(): void {
    this.unsubscribe();
  }

  private finish(run: MachineRun, status: MachineRun['status'], patch: Partial<MachineRun> = {}) {
    if (run.status === 'done' || run.status === 'cancelled' || run.status === 'error') return;
    Object.assign(run, patch, {
      status,
      updatedAt: Date.now(),
      completedAt: Date.now(),
    });
    if (this.activeBySession.get(run.sessionId) === run.id)
      this.activeBySession.delete(run.sessionId);
    this.humanRequests.delete(run.id);
  }

  private onServerMessage(message: ServerMessage): void {
    if (message.type !== 'session.event') return;
    const runId = this.activeBySession.get(message.sessionId);
    if (!runId) return;
    const run = this.runs.get(runId);
    if (!run) return;
    const event = machineEvent(message.event);
    if (event.type === 'permissionRequested') {
      let pending = this.humanRequests.get(run.id);
      if (!pending) {
        pending = new Map();
        this.humanRequests.set(run.id, pending);
      }
      pending.set(event.request.requestId, 'permission');
      run.status = 'awaitingPermission';
      run.updatedAt = Date.now();
    } else if (event.type === 'elicitationRequested') {
      let pending = this.humanRequests.get(run.id);
      if (!pending) {
        pending = new Map();
        this.humanRequests.set(run.id, pending);
      }
      pending.set(event.request.requestId, 'input');
      run.status = 'awaitingInput';
      run.updatedAt = Date.now();
    } else if (event.type === 'permissionResolved' || event.type === 'elicitationResolved') {
      const pending = this.humanRequests.get(run.id);
      pending?.delete(event.requestId);
      if (
        !pending?.size &&
        (run.status === 'awaitingPermission' || run.status === 'awaitingInput')
      ) {
        run.status = 'running';
        run.updatedAt = Date.now();
      }
    } else if (event.type === 'error') {
      run.error = event.message ?? 'unknown error';
      run.updatedAt = Date.now();
    } else if (event.type === 'turnEnded') {
      const stopReason = event.stopReason;
      this.finish(
        run,
        stopReason === 'cancelled' ? 'cancelled' : stopReason === 'error' ? 'error' : 'done',
        {
          stopReason,
        },
      );
    }
  }

  start(input: {
    agent: MachineAgent;
    sessionId: string;
    text: string;
    clientRequestId?: string;
  }): { run: MachineRun; created: boolean } {
    const idempotencyKey = input.clientRequestId
      ? `${input.agent.id}:${input.sessionId}:${input.clientRequestId}`
      : undefined;
    const existingId = idempotencyKey ? this.idempotency.get(idempotencyKey) : undefined;
    const existing = existingId ? this.runs.get(existingId) : undefined;
    if (existing) return { run: { ...existing }, created: false };

    if (this.sessions.isSubagent(input.sessionId)) {
      throw new MachineApiError(403, 'subagent_read_only', 'subagent sessions are read-only');
    }
    const state = this.sessions.openStates().find((s) => s.sessionId === input.sessionId);
    if (!state) throw new MachineApiError(404, 'session_not_open', 'session is not open');
    if (state.loading)
      throw new MachineApiError(409, 'session_loading', 'session is still loading');
    if (state.turn !== 'idle' || this.activeBySession.has(input.sessionId)) {
      throw new MachineApiError(409, 'session_busy', 'session is already working');
    }

    const run: MachineRun = {
      id: crypto.randomUUID(),
      sessionId: input.sessionId,
      status: 'running',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      ...(input.clientRequestId ? { clientRequestId: input.clientRequestId } : {}),
    };
    this.runs.set(run.id, run);
    this.activeBySession.set(input.sessionId, run.id);
    if (idempotencyKey) {
      this.idempotency.set(idempotencyKey, run.id);
      this.idempotencyByRun.set(run.id, idempotencyKey);
    }
    this.prune();

    void this.sessions
      .prompt(input.sessionId, [{ type: 'text', text: input.text }])
      .then((result) => {
        this.finish(run, result.stopReason === 'cancelled' ? 'cancelled' : 'done', {
          stopReason: result.stopReason,
        });
      })
      .catch((error) => {
        this.finish(run, 'error', {
          error: (error as Error).message,
          stopReason: 'error',
        });
      });
    return { run: { ...run }, created: true };
  }

  get(id: string): MachineRun | undefined {
    const run = this.runs.get(id);
    return run ? { ...run } : undefined;
  }

  activeForSession(sessionId: string): MachineRun | undefined {
    const id = this.activeBySession.get(sessionId);
    return id ? this.get(id) : undefined;
  }

  private prune(): void {
    if (this.runs.size <= MAX_RUNS) return;
    // Idempotent runs stay resident: evicting them would make a retry duplicate the prompt.
    const completed = [...this.runs.values()]
      .filter((run) => run.completedAt && !this.idempotencyByRun.has(run.id))
      .sort((a, b) => (a.completedAt ?? 0) - (b.completedAt ?? 0));
    for (const run of completed.slice(0, this.runs.size - MAX_RUNS)) {
      this.runs.delete(run.id);
    }
  }
}

const CreateSession = z.object({ cwd: z.string().min(1).max(4096) }).strict();
const EmptyBody = z.object({}).strict();
const PromptBody = z
  .object({
    text: z.string().min(1).max(20000),
    clientRequestId: z.string().min(1).max(128).optional(),
  })
  .strict();

/** Small stable HTTP API for machine clients; independent from the UI websocket protocol. */
export class MachineApi {
  private runs: MachineRunManager;

  constructor(private deps: { sessions: SessionManager; agentAuth: AgentAuthStore }) {
    this.runs = new MachineRunManager(deps.sessions);
  }

  close(): void {
    this.runs.close();
  }

  private json(res: http.ServerResponse, body: unknown, status = 200): void {
    const payload = JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(payload);
  }

  private error(res: http.ServerResponse, error: unknown): void {
    const e =
      error instanceof MachineApiError
        ? error
        : new MachineApiError(500, 'internal_error', (error as Error).message);
    this.json(res, { error: { code: e.code, message: e.message } }, e.status);
  }

  private authenticate(req: http.IncomingMessage, touch = true): MachineAgent {
    const token = req.headers.authorization?.match(/^Bearer (dpa_[\w-]{43})$/)?.[1];
    const agent = this.deps.agentAuth.authenticate(token, touch);
    if (!agent)
      throw new MachineApiError(401, 'unauthorized', 'valid machine bearer token required');
    return agent;
  }

  private requireScope(agent: MachineAgent, scope: MachineApiScope): void {
    if (!agent.scopes.includes(scope)) {
      throw new MachineApiError(403, 'missing_scope', `missing required scope: ${scope}`);
    }
  }

  private reauthenticate(req: http.IncomingMessage, scope: MachineApiScope): MachineAgent {
    const agent = this.authenticate(req, false);
    this.requireScope(agent, scope);
    return agent;
  }

  private requireRootSession(sessionId: string): void {
    if (this.deps.sessions.isSubagent(sessionId)) {
      throw new MachineApiError(403, 'subagent_read_only', 'subagent sessions are read-only');
    }
  }

  async handle(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
    try {
      const agent = this.authenticate(req);
      const parts = url.pathname.split('/').filter(Boolean).slice(2).map(decodeURIComponent);
      const [resource, id, action] = parts;

      if (resource === 'sessions' && !id && req.method === 'GET') {
        this.requireScope(agent, 'sessions:read');
        const open = this.deps.sessions.openStates();
        const summaries = await this.deps.sessions.list(undefined, undefined, false);
        const byId = new Map(
          summaries.map((summary) => [
            summary.sessionId,
            publicSession(
              open.find((state) => state.sessionId === summary.sessionId),
              summary,
            ),
          ]),
        );
        for (const state of open) {
          if (!byId.has(state.sessionId)) byId.set(state.sessionId, publicSession(state));
        }
        this.json(res, { sessions: [...byId.values()] });
        return;
      }

      if (resource === 'sessions' && !id && req.method === 'POST') {
        this.requireScope(agent, 'sessions:write');
        const body = CreateSession.parse(await jsonBody(req));
        this.reauthenticate(req, 'sessions:write');
        const state = await this.deps.sessions.create(body.cwd);
        this.json(res, { session: publicSession(state) }, 201);
        return;
      }

      if (resource === 'sessions' && id && !action && req.method === 'GET') {
        this.requireScope(agent, 'sessions:read');
        const state = this.deps.sessions.openStates().find((s) => s.sessionId === id);
        const summary = this.deps.sessions.summaries().find((s) => s.sessionId === id);
        if (!state && !summary)
          throw new MachineApiError(404, 'session_not_found', 'session not found');
        this.json(res, { session: publicSession(state, summary) });
        return;
      }

      if (resource === 'sessions' && id && action === 'open' && req.method === 'POST') {
        this.requireScope(agent, 'sessions:write');
        this.requireRootSession(id);
        const body = CreateSession.parse(await jsonBody(req));
        this.reauthenticate(req, 'sessions:write');
        const state = await this.deps.sessions.open(
          id,
          this.deps.sessions.validateWorkspaceCwd(body.cwd),
        );
        this.json(res, { session: publicSession(state) });
        return;
      }

      if (resource === 'sessions' && id && action === 'events' && req.method === 'GET') {
        this.requireScope(agent, 'sessions:read');
        const afterSeq = Math.max(0, Number(url.searchParams.get('afterSeq') ?? '0') || 0);
        const limit = Math.min(
          Math.max(Number(url.searchParams.get('limit') ?? '100') || 100, 1),
          200,
        );
        const result = this.deps.sessions.eventsSince(id, afterSeq, limit);
        if (!result) throw new MachineApiError(404, 'session_not_open', 'session is not open');
        this.json(res, {
          sessionId: id,
          ...result,
          events: result.events.map((entry) => ({
            ...entry,
            event: sanitizeMachineEvent(entry.event),
          })),
        });
        return;
      }

      if (resource === 'sessions' && id && action === 'transcript' && req.method === 'GET') {
        this.requireScope(agent, 'sessions:read');
        const state = this.deps.sessions.openStates().find((s) => s.sessionId === id);
        if (!state) throw new MachineApiError(404, 'session_not_open', 'session is not open');
        this.json(res, { session: publicSession(state), items: machineTranscript(state) });
        return;
      }

      if (resource === 'sessions' && id && action === 'prompts' && req.method === 'POST') {
        this.requireScope(agent, 'prompts:write');
        const body = PromptBody.parse(await jsonBody(req));
        const currentAgent = this.reauthenticate(req, 'prompts:write');
        const result = this.runs.start({
          agent: currentAgent,
          sessionId: id,
          text: body.text,
          ...(body.clientRequestId ? { clientRequestId: body.clientRequestId } : {}),
        });
        this.json(res, { run: result.run }, result.created ? 202 : 200);
        return;
      }

      if (resource === 'sessions' && id && action === 'cancel' && req.method === 'POST') {
        this.requireScope(agent, 'sessions:write');
        this.requireRootSession(id);
        EmptyBody.parse(await jsonBody(req));
        this.reauthenticate(req, 'sessions:write');
        await this.deps.sessions.cancel(id);
        this.json(res, { ok: true, run: this.runs.activeForSession(id) }, 202);
        return;
      }

      if (resource === 'runs' && id && !action && req.method === 'GET') {
        this.requireScope(agent, 'sessions:read');
        const run = this.runs.get(id);
        if (!run) throw new MachineApiError(404, 'run_not_found', 'run not found');
        this.json(res, { run });
        return;
      }

      throw new MachineApiError(404, 'not_found', 'not found');
    } catch (error) {
      if (error instanceof z.ZodError) {
        this.error(
          res,
          new MachineApiError(
            400,
            'invalid_request',
            error.issues[0]?.message ?? 'invalid request',
          ),
        );
        return;
      }
      if (!(error instanceof MachineApiError)) {
        const message = (error as Error).message;
        if (message === 'invalid_cwd') {
          this.error(res, new MachineApiError(400, 'invalid_cwd', 'invalid or disallowed cwd'));
          return;
        }
        if (/not logged in|not authenticated|unauthoriz|auth/i.test(message)) {
          this.error(res, new MachineApiError(503, 'agent_unavailable', message));
          return;
        }
        if (/locked|busy|not open|working|loading/i.test(message)) {
          this.error(res, new MachineApiError(409, 'session_conflict', message));
          return;
        }
      }
      this.error(res, error);
    }
  }
}
