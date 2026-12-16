import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AgentProcess } from '../src/server/acp/agent.js';
import { PocketServer } from '../src/server/http.js';
import { Logger, StderrSink } from '../src/server/log.js';
import { stateDir } from '../src/server/paths.js';
import { SessionManager } from '../src/server/sessions.js';
import type {
  AgentsResponse,
  CreateAgentResponse,
  MachineEventsResponse,
  MachineRun,
  MachineTranscriptResponse,
} from '../src/shared/machine-api.js';
import type { ServerMessage } from '../src/shared/protocol.js';

let root: string;
let server: PocketServer;
let agent: AgentProcess;
let sessionManager: SessionManager;
let base: string;
let admin: string;
const cleanups: (() => Promise<void>)[] = [];

const agentCommand = () =>
  `"${process.execPath}" --import tsx "${path.join(import.meta.dirname, 'fake-agent.ts')}"`;

async function boot() {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pocket-machine-api-'));
  process.env.XDG_STATE_HOME = root;
  process.env.XDG_CONFIG_HOME = root;
  process.env.XDG_CACHE_HOME = root;
  process.env.FAKE_AGENT_AUTHED = '1';
  process.env.FAKE_AGENT_FAST = '1';
  const command = agentCommand();
  const log = new Logger(path.join(root, 'server.log'));
  let sessions!: SessionManager;
  agent = new AgentProcess(
    { command, cwd: process.cwd(), log, stderrLog: new StderrSink(path.join(root, 'agent.log')) },
    {
      onStatus: () => {},
      onSessionNotification: (notification) => sessions.handleNotification(notification),
      onTurnStats: (id, stats) => sessions.handleTurnStats(id, stats),
      onBillingInfo: () => {},
      onPermissionRequest: (id, request) => sessions.requestPermission(id, request),
      onElicitation: (req) => sessions.requestElicitation(req),
      onSessionsReopened: () => void sessions.reopenAll(),
    },
  );
  sessions = new SessionManager(agent, [{ path: process.cwd(), name: 'repo' }], log);
  sessionManager = sessions;
  server = new PocketServer({
    agent,
    sessions,
    log,
    dev: false,
    config: {
      host: '127.0.0.1',
      port: 0,
      agentCommand: command,
      agentProcessModel: 'auto',
      workspaces: [{ path: process.cwd(), name: 'repo' }],
    },
  });
  await server.start();
  agent.spawn();
  base = `http://127.0.0.1:${server.port}`;
  admin = fs.readFileSync(path.join(stateDir(), 'admin.token'), 'utf8').trim();
  cleanups.push(async () => {
    agent.dispose();
    await server.stop();
    fs.rmSync(root, { recursive: true, force: true });
  });
  await new Promise((resolve) => setTimeout(resolve, 800));
}

beforeEach(boot);

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

function api(
  route: string,
  options: { method?: string; token?: string; body?: unknown; admin?: boolean } = {},
) {
  return fetch(`${base}${route}`, {
    method: options.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.admin ? { Authorization: `Bearer ${admin}` } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
}

function updateMachinePolicy(patch: unknown) {
  (
    server as unknown as { machinePolicyStore: { update(input: unknown): unknown } }
  ).machinePolicyStore.update(patch);
}

async function createAgent(scopes: string[], name = `agent-${Math.random()}`) {
  const response = await api('/api/auth/agents', {
    method: 'POST',
    admin: true,
    body: { name, scopes },
  });
  expect(response.status).toBe(201);
  return (await response.json()) as CreateAgentResponse;
}

async function waitRun(token: string, runId: string): Promise<MachineRun> {
  for (let i = 0; i < 80; i++) {
    const response = await api(`/api/v1/runs/${runId}`, { token });
    expect(response.status).toBe(200);
    const { run } = (await response.json()) as { run: MachineRun };
    if (!['running', 'awaitingPermission', 'awaitingInput'].includes(run.status)) return run;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('run did not finish');
}

it('creates, lists and revokes scoped machine agents through the local admin API', async () => {
  const created = await createAgent(['sessions:read'], 'reader');
  expect(created.token).toMatch(/^dpa_/);
  expect(created.agent).toMatchObject({ name: 'reader', scopes: ['sessions:read'] });

  const list = await api('/api/auth/agents', { admin: true });
  const body = (await list.json()) as AgentsResponse;
  expect(body.agents).toEqual([expect.objectContaining({ id: created.agent.id })]);
  expect(JSON.stringify(body)).not.toContain(created.token);
  expect(JSON.stringify(body)).not.toMatch(/tokenHash/);

  const missingScope = await api('/api/v1/sessions', {
    method: 'POST',
    token: created.token,
    body: { cwd: process.cwd() },
  });
  expect(missingScope.status).toBe(403);
  expect((await api('/api/v1/sessions', { token: created.token })).status).toBe(200);

  const revoked = await api(`/api/auth/agents/${created.agent.id}`, {
    method: 'DELETE',
    admin: true,
    body: {},
  });
  expect(revoked.status).toBe(200);
  expect((await api('/api/v1/sessions', { token: created.token })).status).toBe(401);
});

it('runs prompts asynchronously and returns the same run for an idempotent retry', async () => {
  const created = await createAgent(['sessions:read', 'sessions:write', 'prompts:write']);
  const token = created.token;
  expect((await api('/api/v1/sessions')).status).toBe(401);
  expect((await api('/api/v1/sessions', { token: 'dpa_wrong' })).status).toBe(401);

  const wrongMediaType = await fetch(`${base}/api/v1/sessions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: '{}',
  });
  expect(wrongMediaType.status).toBe(415);
  expect(await wrongMediaType.json()).toMatchObject({
    error: { code: 'unsupported_media_type' },
  });

  const sessionResponse = await api('/api/v1/sessions', {
    method: 'POST',
    token,
    body: { cwd: process.cwd() },
  });
  expect(sessionResponse.status).toBe(201);
  const { session } = (await sessionResponse.json()) as {
    session: { sessionId: string; open: boolean };
  };
  expect(session.open).toBe(true);

  const input = { text: 'STEP_FIXTURE machine api', clientRequestId: 'req-1' };
  const first = await api(`/api/v1/sessions/${session.sessionId}/prompts`, {
    method: 'POST',
    token,
    body: input,
  });
  expect(first.status).toBe(202);
  const { run } = (await first.json()) as { run: MachineRun };
  expect(run).toMatchObject({ status: 'running', clientRequestId: 'req-1' });

  const retry = await api(`/api/v1/sessions/${session.sessionId}/prompts`, {
    method: 'POST',
    token,
    body: input,
  });
  expect(retry.status).toBe(200);
  expect(((await retry.json()) as { run: MachineRun }).run.id).toBe(run.id);

  const finished = await waitRun(token, run.id);
  expect(finished).toMatchObject({ status: 'done', stopReason: 'end_turn' });
  expect(finished.completedAt).toBeGreaterThan(0);

  const eventsResponse = await api(`/api/v1/sessions/${session.sessionId}/events?afterSeq=0`, {
    token,
  });
  expect(eventsResponse.status).toBe(200);
  const events = (await eventsResponse.json()) as MachineEventsResponse;
  expect(events.events.length).toBeGreaterThan(1);
  expect(events.events.some((entry) => entry.event.type === 'userPrompt')).toBe(true);
  expect(events.events.some((entry) => entry.event.type === 'turnEnded')).toBe(true);
  expect(events.latestSeq).toBe(events.events.at(-1)?.seq);
  expect(events.truncated).toBe(false);

  const incremental = (await (
    await api(`/api/v1/sessions/${session.sessionId}/events?afterSeq=${events.latestSeq}`, {
      token,
    })
  ).json()) as MachineEventsResponse;
  expect(incremental.events).toEqual([]);

  const transcriptResponse = await api(`/api/v1/sessions/${session.sessionId}/transcript`, {
    token,
  });
  expect(transcriptResponse.status).toBe(200);
  const transcript = (await transcriptResponse.json()) as MachineTranscriptResponse;
  expect(transcript.session.sessionId).toBe(session.sessionId);
  expect(
    transcript.items.some((item) => item.kind === 'user' && item.text.includes('machine api')),
  ).toBe(true);
  expect(transcript.items.some((item) => item.kind === 'assistant' && item.text.length > 0)).toBe(
    true,
  );
});

it('enforces the machine policy for session creation and initial modes', async () => {
  const created = await createAgent(['sessions:read', 'sessions:write']);
  const token = created.token;

  const disabled = await api('/api/v1/sessions', {
    method: 'POST',
    token,
    body: { cwd: process.cwd(), mode: 'plan' },
  });
  expect(disabled.status).toBe(403);
  expect(await disabled.json()).toMatchObject({ error: { code: 'machine_mode_disabled' } });

  updateMachinePolicy({ allowSetMode: true, allowedModes: ['plan'] });
  const messages: ServerMessage[] = [];
  const stopListening = sessionManager.onEvent((message) => messages.push(message));
  const planned = await api('/api/v1/sessions', {
    method: 'POST',
    token,
    body: { cwd: process.cwd(), mode: 'plan' },
  });
  stopListening();
  expect(planned.status).toBe(201);
  const plannedBody = (await planned.json()) as {
    session: { sessionId: string; currentMode?: string; modes?: string[] };
  };
  expect(plannedBody.session.currentMode).toBe('plan');
  expect(plannedBody.session.modes).toEqual(
    expect.arrayContaining(['normal', 'plan', 'accept-edits', 'bypass']),
  );
  const finalSnapshot = messages.findLast(
    (message) =>
      message.type === 'session.snapshot' &&
      message.state.sessionId === plannedBody.session.sessionId,
  );
  expect(finalSnapshot).toMatchObject({
    type: 'session.snapshot',
    state: { currentMode: 'plan', loading: false },
  });

  const bypass = await api('/api/v1/sessions', {
    method: 'POST',
    token,
    body: { cwd: process.cwd(), mode: 'bypass' },
  });
  expect(bypass.status).toBe(403);
  expect(await bypass.json()).toMatchObject({ error: { code: 'machine_mode_not_allowed' } });

  const unavailable = await api('/api/v1/sessions', {
    method: 'POST',
    token,
    body: { cwd: process.cwd(), mode: 'smart' },
  });
  expect(unavailable.status).toBe(403);
  expect(await unavailable.json()).toMatchObject({ error: { code: 'machine_mode_not_allowed' } });

  updateMachinePolicy({ allowedModes: ['plan', 'smart'] });
  const notOffered = await api('/api/v1/sessions', {
    method: 'POST',
    token,
    body: { cwd: process.cwd(), mode: 'smart' },
  });
  expect(notOffered.status).toBe(409);
  expect(await notOffered.json()).toMatchObject({ error: { code: 'machine_mode_unavailable' } });

  updateMachinePolicy({ allowCreateSessions: false });
  const creationDisabled = await api('/api/v1/sessions', {
    method: 'POST',
    token,
    body: { cwd: process.cwd() },
  });
  expect(creationDisabled.status).toBe(403);
  expect(await creationDisabled.json()).toMatchObject({
    error: { code: 'machine_create_disabled' },
  });
});

it('blocks prompts while an initial mode is still being applied', async () => {
  const created = await createAgent(['sessions:read', 'sessions:write', 'prompts:write']);
  updateMachinePolicy({ allowSetMode: true, allowedModes: ['plan'] });

  let releaseMode!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseMode = resolve;
  });
  const originalSetMode = agent.setMode.bind(agent);
  const setMode = vi
    .spyOn(agent, 'setMode')
    .mockImplementation(async (sessionId: string, modeId: string) => {
      await gate;
      return originalSetMode(sessionId, modeId);
    });

  try {
    const createResponse = api('/api/v1/sessions', {
      method: 'POST',
      token: created.token,
      body: { cwd: process.cwd(), mode: 'plan' },
    });
    for (let i = 0; i < 100 && setMode.mock.calls.length === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(setMode).toHaveBeenCalled();
    const sessionId = setMode.mock.calls[0]?.[0];
    expect(sessionId).toBeTruthy();
    if (!sessionId) throw new Error('missing created session id');

    const earlyPrompt = await api(`/api/v1/sessions/${sessionId}/prompts`, {
      method: 'POST',
      token: created.token,
      body: { text: 'too soon' },
    });
    expect(earlyPrompt.status).toBe(409);
    expect(await earlyPrompt.json()).toMatchObject({ error: { code: 'session_loading' } });
    await expect(
      sessionManager.prompt(sessionId, [{ type: 'text', text: 'too soon' }]),
    ).rejects.toThrow('initial session mode is being applied');

    releaseMode();
    const response = await createResponse;
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ session: { currentMode: 'plan' } });
  } finally {
    releaseMode();
    setMode.mockRestore();
  }
});

it('rechecks the mode policy after creating the session and cleans up', async () => {
  const created = await createAgent(['sessions:read', 'sessions:write']);
  updateMachinePolicy({ allowSetMode: true, allowedModes: ['plan'] });
  const beforeResponse = await api('/api/v1/sessions', { token: created.token });
  const before = ((await beforeResponse.json()) as { sessions: unknown[] }).sessions.length;

  let releaseCreate!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseCreate = resolve;
  });
  const originalNewSession = agent.newSession.bind(agent);
  const newSession = vi.spyOn(agent, 'newSession').mockImplementation(async (cwd: string) => {
    await gate;
    return originalNewSession(cwd);
  });

  try {
    const createResponse = api('/api/v1/sessions', {
      method: 'POST',
      token: created.token,
      body: { cwd: process.cwd(), mode: 'plan' },
    });
    for (let i = 0; i < 100 && newSession.mock.calls.length === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(newSession).toHaveBeenCalled();
    updateMachinePolicy({ allowSetMode: false });
    releaseCreate();

    const response = await createResponse;
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: 'machine_mode_disabled' } });
    const listedResponse = await api('/api/v1/sessions', { token: created.token });
    const listed = ((await listedResponse.json()) as { sessions: unknown[] }).sessions.length;
    expect(listed).toBe(before);
  } finally {
    releaseCreate();
    newSession.mockRestore();
  }
});

it('rechecks the mode policy again while applying the initial mode', async () => {
  const created = await createAgent(['sessions:read', 'sessions:write']);
  updateMachinePolicy({ allowSetMode: true, allowedModes: ['plan'] });
  const beforeResponse = await api('/api/v1/sessions', { token: created.token });
  const before = ((await beforeResponse.json()) as { sessions: unknown[] }).sessions.length;
  const originalSetMode = agent.setMode.bind(agent);
  const setMode = vi
    .spyOn(agent, 'setMode')
    .mockImplementation(async (sessionId: string, modeId: string) => {
      updateMachinePolicy({ allowSetMode: false });
      return originalSetMode(sessionId, modeId);
    });

  try {
    const response = await api('/api/v1/sessions', {
      method: 'POST',
      token: created.token,
      body: { cwd: process.cwd(), mode: 'plan' },
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: 'machine_mode_disabled' } });
    const listedResponse = await api('/api/v1/sessions', { token: created.token });
    const listed = ((await listedResponse.json()) as { sessions: unknown[] }).sessions.length;
    expect(listed).toBe(before);
  } finally {
    setMode.mockRestore();
  }
});

it('rejects initial modes when the agent cannot clean up a failed create', async () => {
  const created = await createAgent(['sessions:read', 'sessions:write']);
  updateMachinePolicy({ allowSetMode: true, allowedModes: ['plan'] });
  const canDelete = vi.spyOn(sessionManager, 'canDeleteSessions').mockReturnValue(false);
  try {
    const before = (await (await api('/api/v1/sessions', { token: created.token })).json()) as {
      sessions: unknown[];
    };
    const response = await api('/api/v1/sessions', {
      method: 'POST',
      token: created.token,
      body: { cwd: process.cwd(), mode: 'plan' },
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: 'machine_mode_create_unsupported' },
    });
    const listed = (await (await api('/api/v1/sessions', { token: created.token })).json()) as {
      sessions: unknown[];
    };
    expect(listed.sessions).toHaveLength(before.sessions.length);
  } finally {
    canDelete.mockRestore();
  }
});

it('changes modes through the machine API only for allowed modes', async () => {
  const created = await createAgent(['sessions:read', 'sessions:write']);
  const token = created.token;
  updateMachinePolicy({ allowSetMode: true, allowedModes: ['plan'] });

  const sessionResponse = await api('/api/v1/sessions', {
    method: 'POST',
    token,
    body: { cwd: process.cwd() },
  });
  const { session } = (await sessionResponse.json()) as { session: { sessionId: string } };

  const changed = await api(`/api/v1/sessions/${session.sessionId}/mode`, {
    method: 'POST',
    token,
    body: { mode: 'plan' },
  });
  expect(changed.status).toBe(200);
  expect(await changed.json()).toMatchObject({ session: { currentMode: 'plan' } });

  const bypass = await api(`/api/v1/sessions/${session.sessionId}/mode`, {
    method: 'POST',
    token,
    body: { mode: 'bypass' },
  });
  expect(bypass.status).toBe(403);
  expect(await bypass.json()).toMatchObject({ error: { code: 'machine_mode_not_allowed' } });

  const listed = (await (await api('/api/v1/sessions', { token })).json()) as {
    sessions: { sessionId: string; currentMode?: string }[];
  };
  expect(listed.sessions.find((item) => item.sessionId === session.sessionId)?.currentMode).toBe(
    'plan',
  );
});

it('exposes the same machine operations through the MCP endpoint', async () => {
  const created = await createAgent(['sessions:read', 'sessions:write', 'prompts:write']);
  const client = new Client({ name: 'machine-api-test', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${created.token}` } },
  });
  await client.connect(transport);

  const tools = await client.listTools();
  expect(tools.tools.map((tool) => tool.name)).toEqual(
    expect.arrayContaining([
      'pocket_list_sessions',
      'pocket_create_session',
      'pocket_open_session',
      'pocket_set_mode',
      'pocket_send_message',
      'pocket_wait_run',
      'pocket_get_events',
      'pocket_get_transcript',
      'pocket_cancel',
    ]),
  );

  const createdResult = await client.callTool({
    name: 'pocket_create_session',
    arguments: { cwd: process.cwd() },
  });
  const createdData = createdResult.structuredContent as {
    session: { sessionId: string; open: boolean };
  };
  expect(createdData.session.open).toBe(true);

  const sentResult = await client.callTool({
    name: 'pocket_send_message',
    arguments: {
      sessionId: createdData.session.sessionId,
      text: 'STEP_FIXTURE through mcp',
      clientRequestId: 'mcp-req-1',
    },
  });
  const sent = sentResult.structuredContent as { run: MachineRun; created: boolean };
  expect(sent.created).toBe(true);
  expect(sent.run.status).toBe('running');

  const waitedResult = await client.callTool({
    name: 'pocket_wait_run',
    arguments: { runId: sent.run.id, timeoutMs: 10_000 },
  });
  const waited = waitedResult.structuredContent as { run: MachineRun };
  expect(waited.run.status).toBe('done');

  const transcriptResult = await client.callTool({
    name: 'pocket_get_transcript',
    arguments: { sessionId: createdData.session.sessionId },
  });
  const transcript = transcriptResult.structuredContent as MachineTranscriptResponse;
  expect(transcript.items.some((item) => item.text.includes('through mcp'))).toBe(true);

  await client.close();
});

it('applies the machine policy to MCP session creation and mode changes', async () => {
  const created = await createAgent(['sessions:read', 'sessions:write']);
  updateMachinePolicy({ allowSetMode: true, allowedModes: ['plan', 'bypass'] });
  const client = new Client({ name: 'machine-api-test', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${created.token}` } },
  });
  await client.connect(transport);

  const createdResult = await client.callTool({
    name: 'pocket_create_session',
    arguments: { cwd: process.cwd(), mode: 'plan' },
  });
  expect(createdResult.isError).not.toBe(true);
  const createdData = createdResult.structuredContent as {
    session: { sessionId: string; currentMode?: string };
  };
  expect(createdData.session.currentMode).toBe('plan');

  const changedResult = await client.callTool({
    name: 'pocket_set_mode',
    arguments: { sessionId: createdData.session.sessionId, mode: 'bypass' },
  });
  expect(changedResult.isError).not.toBe(true);
  expect(changedResult.structuredContent).toMatchObject({ session: { currentMode: 'bypass' } });

  updateMachinePolicy({ allowSetMode: false });
  const disabledResult = await client.callTool({
    name: 'pocket_set_mode',
    arguments: { sessionId: createdData.session.sessionId, mode: 'plan' },
  });
  expect(disabledResult.isError).toBe(true);
  expect(JSON.stringify(disabledResult.content)).toContain('machine mode changes are disabled');

  await client.close();
});

it('rejects MCP tool calls after the machine token is revoked', async () => {
  const created = await createAgent(['sessions:read', 'sessions:write']);
  const client = new Client({ name: 'machine-api-test', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${created.token}` } },
  });
  await client.connect(transport);

  const before = await client.callTool({ name: 'pocket_list_sessions', arguments: {} });
  expect(before.isError).not.toBe(true);
  const revoked = await api(`/api/auth/agents/${created.agent.id}`, {
    method: 'DELETE',
    admin: true,
    body: {},
  });
  expect(revoked.status).toBe(200);

  await expect(client.callTool({ name: 'pocket_list_sessions', arguments: {} })).rejects.toThrow(
    'valid machine bearer token required',
  );
  await client.close();
});

it('caps MCP wait polling at the requested timeout', async () => {
  const created = await createAgent(['sessions:read', 'sessions:write', 'prompts:write']);
  const token = created.token;
  const sessionResponse = await api('/api/v1/sessions', {
    method: 'POST',
    token,
    body: { cwd: process.cwd() },
  });
  const { session } = (await sessionResponse.json()) as { session: { sessionId: string } };
  const slow = await api(`/api/v1/sessions/${session.sessionId}/prompts`, {
    method: 'POST',
    token,
    body: { text: 'QUEUE_HOLD' },
  });
  const { run } = (await slow.json()) as { run: MachineRun };

  const client = new Client({ name: 'machine-api-test', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);
  const startedAt = Date.now();
  const waitedResult = await client.callTool({
    name: 'pocket_wait_run',
    arguments: { runId: run.id, timeoutMs: 50 },
  });
  const elapsed = Date.now() - startedAt;
  const waited = waitedResult.structuredContent as { run: MachineRun };
  expect(waited.run.status).toBe('running');
  expect(elapsed).toBeLessThan(450);
  await client.close();
  await api(`/api/v1/sessions/${session.sessionId}/cancel`, {
    method: 'POST',
    token,
    body: {},
  });
});

it('rejects a second machine prompt while the session is busy and accepts cancellation', async () => {
  const created = await createAgent(['sessions:read', 'sessions:write', 'prompts:write']);
  const token = created.token;
  const sessionResponse = await api('/api/v1/sessions', {
    method: 'POST',
    token,
    body: { cwd: process.cwd() },
  });
  const { session } = (await sessionResponse.json()) as { session: { sessionId: string } };

  const slow = await api(`/api/v1/sessions/${session.sessionId}/prompts`, {
    method: 'POST',
    token,
    body: { text: 'QUEUE_HOLD' },
  });
  expect(slow.status).toBe(202);
  const { run } = (await slow.json()) as { run: MachineRun };

  const busy = await api(`/api/v1/sessions/${session.sessionId}/prompts`, {
    method: 'POST',
    token,
    body: { text: 'STEP_FIXTURE should not start' },
  });
  expect(busy.status).toBe(409);
  expect(await busy.json()).toMatchObject({ error: { code: 'session_busy' } });

  const cancel = await api(`/api/v1/sessions/${session.sessionId}/cancel`, {
    method: 'POST',
    token,
    body: {},
  });
  expect(cancel.status).toBe(202);
  const finished = await waitRun(token, run.id);
  expect(finished.status).toBe('cancelled');
});

it('cancellation resolves a pending elicitation so the run can finish', async () => {
  const created = await createAgent(['sessions:read', 'sessions:write', 'prompts:write']);
  const token = created.token;
  const sessionResponse = await api('/api/v1/sessions', {
    method: 'POST',
    token,
    body: { cwd: process.cwd() },
  });
  const { session } = (await sessionResponse.json()) as {
    session: { sessionId: string };
  };

  const started = await api(`/api/v1/sessions/${session.sessionId}/prompts`, {
    method: 'POST',
    token,
    body: { text: 'ELICIT_FORM' },
  });
  expect(started.status).toBe(202);
  const { run } = (await started.json()) as { run: MachineRun };
  let awaitingInput = false;
  for (let i = 0; i < 80 && !awaitingInput; i++) {
    const current = await api(`/api/v1/runs/${run.id}`, { token });
    const body = (await current.json()) as { run: MachineRun };
    awaitingInput = body.run.status === 'awaitingInput';
    if (!awaitingInput) await new Promise((resolve) => setTimeout(resolve, 50));
  }
  expect(awaitingInput).toBe(true);

  const cancel = await api(`/api/v1/sessions/${session.sessionId}/cancel`, {
    method: 'POST',
    token,
    body: {},
  });
  expect(cancel.status).toBe(202);
  const finished = await waitRun(token, run.id);
  expect(finished.status).not.toBe('awaitingInput');
});

it('opens an existing agent session through the machine API', async () => {
  const created = await createAgent(['sessions:read', 'sessions:write']);
  const token = created.token;
  let existing: { sessionId: string } | undefined;
  for (let i = 0; i < 30 && !existing; i++) {
    const response = await api('/api/v1/sessions', { token });
    const body = (await response.json()) as { sessions: { sessionId: string }[] };
    existing = body.sessions.find((session) => session.sessionId === 'fake-session-middle');
    if (!existing) await new Promise((resolve) => setTimeout(resolve, 100));
  }
  expect(existing).toBeTruthy();

  const opened = await api(`/api/v1/sessions/${existing?.sessionId}/open`, {
    method: 'POST',
    token,
    body: { cwd: process.cwd() },
  });
  expect(opened.status).toBe(200);
  const body = (await opened.json()) as {
    session: { sessionId: string; open: boolean; loading: boolean };
  };
  expect(body.session).toMatchObject({ open: true, loading: false });

  const invalid = await api('/api/v1/sessions', {
    method: 'POST',
    token,
    body: { cwd: '/definitely/not/a/workspace' },
  });
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toMatchObject({ error: { code: 'invalid_cwd' } });
});

it('marks warm history reloads so incremental machine clients resynchronize', async () => {
  const created = await createAgent(['sessions:read', 'sessions:write']);
  const token = created.token;
  const open = () =>
    api('/api/v1/sessions/fake-session-middle/open', {
      method: 'POST',
      token,
      body: { cwd: process.cwd() },
    });

  expect((await open()).status).toBe(200);
  const initial = (await (
    await api('/api/v1/sessions/fake-session-middle/events?afterSeq=0', { token })
  ).json()) as MachineEventsResponse;
  expect((await open()).status).toBe(200);

  const incremental = (await (
    await api(`/api/v1/sessions/fake-session-middle/events?afterSeq=${initial.latestSeq}`, {
      token,
    })
  ).json()) as MachineEventsResponse;
  expect(
    incremental.events.some(
      (entry) => entry.event.type === 'transcriptReset' && entry.event.reason === 'reload',
    ),
  ).toBe(true);
});

it('keeps machine event cursors monotonic across close and reopen', async () => {
  const created = await createAgent(['sessions:read', 'sessions:write']);
  const token = created.token;
  const open = () =>
    api('/api/v1/sessions/fake-session-middle/open', {
      method: 'POST',
      token,
      body: { cwd: process.cwd() },
    });

  expect((await open()).status).toBe(200);
  const before = (await (
    await api('/api/v1/sessions/fake-session-middle/events?afterSeq=0', { token })
  ).json()) as MachineEventsResponse;
  sessionManager.close('fake-session-middle');
  expect((await open()).status).toBe(200);

  const after = (await (
    await api(`/api/v1/sessions/fake-session-middle/events?afterSeq=${before.latestSeq}`, {
      token,
    })
  ).json()) as MachineEventsResponse;
  expect(after.latestSeq).toBeGreaterThan(before.latestSeq);
  expect(after.events.every((entry) => entry.seq > before.latestSeq)).toBe(true);
  const resetIndex = after.events.findIndex(
    (entry) => entry.event.type === 'transcriptReset' && entry.event.reason === 'reload',
  );
  const loadingDoneIndex = after.events.findLastIndex(
    (entry) => entry.event.type === 'loading' && entry.event.loading === false,
  );
  expect(resetIndex).toBeGreaterThanOrEqual(0);
  expect(loadingDoneIndex).toBeGreaterThanOrEqual(0);
  expect(resetIndex).toBeGreaterThan(loadingDoneIndex);
});

it('redacts binary event payloads without dropping textual data fields', async () => {
  const created = await createAgent(['sessions:read', 'sessions:write', 'prompts:write']);
  const token = created.token;
  const sessionResponse = await api('/api/v1/sessions', {
    method: 'POST',
    token,
    body: { cwd: process.cwd() },
  });
  const { session } = (await sessionResponse.json()) as { session: { sessionId: string } };

  const prompt = await api(`/api/v1/sessions/${session.sessionId}/prompts`, {
    method: 'POST',
    token,
    body: { text: 'MACHINE_MEDIA_EVENT' },
  });
  const { run } = (await prompt.json()) as { run: MachineRun };
  expect((await waitRun(token, run.id)).status).toBe('done');

  const events = (await (
    await api(`/api/v1/sessions/${session.sessionId}/events?afterSeq=0`, { token })
  ).json()) as MachineEventsResponse;
  const toolEvent = events.events.find(
    (entry) => entry.event.type === 'toolCall' && entry.event.toolCallId === 'tc-media#1',
  )?.event;
  expect(toolEvent?.type).toBe('toolCall');
  if (toolEvent?.type !== 'toolCall') throw new Error('missing media tool event');

  const wrapper = toolEvent.content?.[0] as
    | { content?: { data?: string; _meta?: Record<string, unknown> } }
    | undefined;
  expect(wrapper?.content?.data).toBe('');
  expect(wrapper?.content?._meta).toMatchObject({
    'devin-pocket/redactedPayload': true,
    'devin-pocket/redactedPayloadLength': 8,
  });
  expect(toolEvent.rawInput).toMatchObject({
    data: 'plain input data',
    blob: 'plain input blob',
  });
  expect(toolEvent.rawOutput).toMatchObject({ data: 'plain output data' });
});
