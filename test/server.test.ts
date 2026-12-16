import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SessionUpdate } from '@agentclientprotocol/sdk';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { AgentProcess } from '../src/server/acp/agent.js';
import { normalizeUpdate } from '../src/server/acp/normalize.js';
import { PocketServer } from '../src/server/http.js';
import { Logger, StderrSink } from '../src/server/log.js';
import { SessionManager } from '../src/server/sessions.js';
import {
  MAX_IMAGE_BYTES,
  MAX_PROMPT_IMAGE_BYTES,
  MAX_PROMPT_IMAGES,
  MAX_WS_PAYLOAD_BYTES,
} from '../src/shared/attachments.js';
import { estimateCost } from '../src/shared/cost.js';
import type {
  ClientEnvelope,
  ConversationStep,
  RevertPreview,
  ServerMessage,
  SessionState,
} from '../src/shared/protocol.js';

// Isolated XDG dirs per run so nothing touches ~/.local/state.
const tmp = mkdtempSync(path.join(os.tmpdir(), 'devin-pocket-test-'));
process.env.XDG_STATE_HOME = tmp;
process.env.XDG_CONFIG_HOME = tmp;
process.env.XDG_CACHE_HOME = tmp;
process.env.FAKE_AGENT_AUTHED = '1';
process.env.FAKE_AGENT_FAST = '1';
process.env.DEVIN_POCKET_MODELS_FILE = path.join(tmp, 'models.json');

const AGENT_CMD = `"${process.execPath}" --import tsx "${path.join(import.meta.dirname, 'fake-agent.ts')}"`;

writeFileSync(
  process.env.DEVIN_POCKET_MODELS_FILE as string,
  JSON.stringify({
    families: [
      {
        family_label: 'SWE-1.6',
        family_uid: 'swe-1-6',
        variants: [
          {
            model_uid: 'swe-1-6',
            label: 'SWE-1.6',
            cost_tier: 'medium',
            cost_summary: '$1 / 1M input $4 / 1M output',
          },
          { model_uid: 'swe-1-6-fast', label: 'SWE-1.6 Fast', cost_tier: 'high' },
        ],
      },
    ],
  }),
);

interface Harness {
  server: PocketServer;
  agent: AgentProcess;
  sessions: SessionManager;
  port: number;
  stderrFile: string;
  stop: () => Promise<void>;
}

async function boot(): Promise<Harness> {
  const log = new Logger(path.join(tmp, `test-${Date.now()}.log`));
  const stderrFile = path.join(tmp, `agent-${Date.now()}.stderr.log`);
  const stderr = new StderrSink(stderrFile);
  let sessions!: SessionManager;
  const agent = new AgentProcess(
    { command: AGENT_CMD, cwd: process.cwd(), log, stderrLog: stderr },
    {
      onStatus: () => {},
      onSessionNotification: (n) => sessions.handleNotification(n),
      onTurnStats: (sid, st) => sessions.handleTurnStats(sid, st),
      onBillingInfo: () => {},
      onPermissionRequest: (sid, req) => sessions.requestPermission(sid, req),
      onElicitation: (req) => sessions.requestElicitation(req),
      onSessionsReopened: () => void sessions.reopenAll(),
    },
  );
  sessions = new SessionManager(agent, [{ path: process.cwd(), name: 'repo' }], log);
  const server = new PocketServer({
    agent,
    sessions,
    log,
    config: {
      port: 0,
      host: '127.0.0.1',
      agentCommand: AGENT_CMD,
      agentProcessModel: 'auto',
      workspaces: [{ path: process.cwd(), name: 'repo' }],
    },
    dev: true,
  });
  await server.start();
  const addr = server['http' as never] as import('node:http').Server;
  const port = (addr.address() as { port: number }).port;
  agent.spawn();
  await new Promise((r) => setTimeout(r, 1500));
  return {
    server,
    agent,
    sessions,
    port,
    stderrFile,
    stop: async () => {
      agent.dispose();
      await server.stop();
      stderr.end();
    },
  };
}

function wsClient(port: number): {
  ws: WebSocket;
  msgs: ServerMessage[];
  send: (cmd: ClientEnvelope['cmd'], id?: string) => void;
  waitFor: (pred: (m: ServerMessage) => boolean, ms?: number) => Promise<ServerMessage>;
} {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const msgs: ServerMessage[] = [];
  ws.on('message', (d) => msgs.push(JSON.parse(String(d)) as ServerMessage));
  const waiters: { pred: (m: ServerMessage) => boolean; res: (m: ServerMessage) => void }[] = [];
  ws.on('message', (d) => {
    const m = JSON.parse(String(d)) as ServerMessage;
    for (let i = waiters.length - 1; i >= 0; i--) {
      if (waiters[i]?.pred(m)) {
        waiters[i]?.res(m);
        waiters.splice(i, 1);
      }
    }
  });
  return {
    ws,
    msgs,
    send: (cmd, id = `t-${Math.random().toString(36).slice(2, 8)}`) =>
      ws.send(JSON.stringify({ id, cmd } satisfies ClientEnvelope)),
    waitFor: (pred, ms = 15_000) =>
      new Promise((res, rej) => {
        const hit = msgs.find(pred);
        if (hit) return res(hit);
        waiters.push({ pred, res });
        setTimeout(() => rej(new Error('waitFor timeout')), ms);
      }),
  };
}

async function poll(pred: () => boolean, ms = 10_000): Promise<void> {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error('poll timeout');
    await new Promise((r) => setTimeout(r, 100));
  }
}

describe('ACP reconnect', () => {
  async function withAgent(run: (h: Harness) => Promise<void>) {
    const h = await boot();
    try {
      await run(h);
    } finally {
      await h.stop();
    }
  }

  function transcript(state: Awaited<ReturnType<SessionManager['open']>>) {
    return state.items.map(({ id: _id, at: _at, ...item }) => item);
  }

  it.each([false, true])(
    'recovers once from stdout EOF without resending or draining (resume advertised: %s)',
    async (advertisesResume) => {
      vi.stubEnv('FAKE_AGENT_CLOSE_CHANNEL', '1');
      if (advertisesResume) vi.stubEnv('FAKE_AGENT_RESUME', '1');
      try {
        await withAgent(async (h) => {
          const c = wsClient(h.port);
          await c.waitFor((m) => m.type === 'hello');
          const sid = 'recover-eof';
          const before = await h.sessions.open(sid, process.cwd());
          const resume = vi.spyOn(h.agent, 'resumeSession');
          if (advertisesResume) vi.stubEnv('FAKE_AGENT_REPLAY_ITEMS', '1');
          const statuses: string[] = [];
          h.agent.onStatus((s) => statuses.push(s.phase));
          h.sessions.enqueue(sid, [{ type: 'text', text: 'CLOSE_CHANNEL' }]);
          const draft = h.sessions.enqueue(sid, [{ type: 'text', text: 'KEEP_QUEUED' }]);
          if (process.platform === 'win32') {
            // libuv won't close fd 1 on Windows; end the read stream while the child is still alive.
            await c.waitFor(
              (m) =>
                m.type === 'session.event' &&
                m.sessionId === sid &&
                m.event.type === 'agentChunk' &&
                m.event.text === 'Closing channel',
            );
            const child = h.agent['child'];
            if (!child?.pid || child.exitCode !== null) throw new Error('missing live ACP child');
            child.stdout.push(null);
          }
          const reattached = await c.waitFor(
            (m) =>
              m.type === 'session.snapshot' &&
              m.state.sessionId === sid &&
              m.state.seq > before.seq &&
              m.state.queue.some((q) => q.id === draft),
          );
          if (reattached.type !== 'session.snapshot') throw new Error('missing reattach snapshot');
          expect(transcript(reattached.state).slice(0, before.items.length)).toEqual(
            transcript(before),
          );
          expect(reattached.state.items).toHaveLength(
            before.items.length + Number(advertisesResume),
          );
          if (advertisesResume) {
            expect(reattached.state.items.at(-1)).toMatchObject({ title: 'Filler call 1' });
          }
          expect(resume).not.toHaveBeenCalled();
          expect(reattached.state.queue).toEqual([
            { id: draft, blocks: [{ type: 'text', text: 'KEEP_QUEUED' }] },
          ]);
          expect(reattached.state.turn).toBe('idle');
          expect(statuses).toEqual(['restarting', 'ready']);
          const stderr = readFileSync(h.stderrFile, 'utf8');
          const pid = Number(stderr.match(/closing channel pid=(\d+)/)?.[1]);
          expect(pid).toBeGreaterThan(0);
          expect(() => process.kill(pid, 0)).toThrow(/ESRCH/);
          expect(stderr.match(/fake-agent: listening/g)).toHaveLength(2);
          expect(stderr.match(/fake-agent: prompt [^\n]+/g)).toEqual([
            'fake-agent: prompt #1: CLOSE_CHANNEL',
          ]);
          expect(h.sessions.openStates().find((s) => s.sessionId === sid)?.queue).toHaveLength(1);
          c.ws.close();
        });
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );

  it('discards a failed load replay without changing the retained state', async () => {
    try {
      await withAgent(async (h) => {
        const sid = 'recover-failed-load';
        await h.sessions.open(sid, process.cwd());
        const load = vi.spyOn(h.agent, 'loadSession');
        const reopen = vi.spyOn(h.sessions, 'reopenAll');
        vi.stubEnv('FAKE_AGENT_FAIL_LOAD', '1');
        h.agent.restart();
        const blocks = [{ type: 'text', text: 'KEEP_QUEUED' }] as const;
        const draft = h.sessions.enqueue(sid, [...blocks]);
        await poll(() => reopen.mock.calls.length > 0);
        const retained = h.sessions.openStates().find((s) => s.sessionId === sid);
        await reopen.mock.results[0]?.value;
        expect(load.mock.calls).toEqual([[sid, process.cwd()]]);
        expect(retained?.queue).toHaveLength(1);
        expect(retained?.items.length).toBeGreaterThan(0);
        expect(h.sessions.openStates().find((s) => s.sessionId === sid)).toEqual(retained);
        const prompt = vi.spyOn(h.agent, 'prompt');
        await expect(h.sessions.sendNow(sid, draft)).rejects.toThrow('not attached');
        await expect(h.sessions.prompt(sid, [...blocks])).rejects.toThrow('not attached');
        const second = h.sessions.enqueue(sid, [{ type: 'text', text: 'ALSO_KEEP_QUEUED' }]);
        expect(prompt).not.toHaveBeenCalled();
        expect(
          h.sessions
            .openStates()
            .find((s) => s.sessionId === sid)
            ?.queue.map((q) => q.id),
        ).toEqual([draft, second]);
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('does not reattach while a replacement handshake needs authentication', async () => {
    try {
      await withAgent(async (h) => {
        await h.sessions.open('recover-auth', process.cwd());
        const reopen = vi.spyOn(h.sessions, 'reopenAll');
        vi.stubEnv('FAKE_AGENT_AUTHED', '0');
        h.agent.restart();
        await poll(() => h.agent.status.phase === 'needsAuth');
        expect(reopen).not.toHaveBeenCalled();
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('commits nested subagent updates and plans only after a successful warm replay', async () => {
    await withAgent(async (h) => {
      const sid = 'recover-subagents';
      await h.sessions.open(sid, process.cwd());
      const replay = (child: string) => {
        h.sessions.handleNotification({
          sessionId: sid,
          update: {
            sessionUpdate: 'plan_update',
            plan: { type: 'markdown', planId: child, content: '# Replayed plan' },
          },
        });
        h.sessions.handleNotification({
          sessionId: sid,
          update: { sessionUpdate: 'subagent_update', sessionId: child, title: 'Reviewer' },
        });
        h.sessions.handleNotification({
          sessionId: child,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: 'Replayed child reply' },
          },
        });
      };
      vi.spyOn(h.agent, 'loadSession')
        .mockImplementationOnce(async () => {
          replay('replayed-child');
          return {};
        })
        .mockImplementationOnce(async () => {
          replay('discarded-child');
          throw new Error('replay interrupted');
        });
      const attached = await h.sessions.open(sid, process.cwd());
      expect(attached.plans).toMatchObject([{ id: 'replayed-child', kind: 'markdown' }]);
      expect(attached.items).toMatchObject([
        { kind: 'subagent', child: { items: [{ kind: 'agent', text: 'Replayed child reply' }] } },
      ]);
      await expect(h.sessions.open(sid, process.cwd())).rejects.toThrow('replay interrupted');
      expect(h.sessions.openStates()).toEqual([attached]);
      expect(h.sessions.isSubagent('replayed-child')).toBe(true);
      expect(h.sessions.isSubagent('discarded-child')).toBe(false);
    });
  });

  it('loads cold sessions and resumes hydrated ones only when advertised', async () => {
    vi.stubEnv('FAKE_AGENT_RESUME', '1');
    try {
      await withAgent(async (h) => {
        const sid = 'recover-resume';
        const load = vi.spyOn(h.agent, 'loadSession');
        const resume = vi.spyOn(h.agent, 'resumeSession');
        const reopen = vi.spyOn(h.sessions, 'reopenAll');
        expect(h.agent.agentInfo?.caps.resumeSession).toBe(true);
        const before = await h.sessions.open(sid, process.cwd());
        expect(load.mock.calls).toEqual([[sid, process.cwd()]]);
        expect(resume).not.toHaveBeenCalled();
        h.sessions.handleNotification({
          sessionId: sid,
          update: {
            sessionUpdate: 'subagent_update',
            sessionId: 'resume-child',
            title: 'Reviewer',
          },
        });
        const retained = h.sessions.openStates().find((s) => s.sessionId === sid);
        const messages: ServerMessage[] = [];
        h.sessions.onEvent((m) => messages.push(m));
        h.agent.restart();
        h.sessions.enqueue(sid, [{ type: 'text', text: 'KEEP_QUEUED' }]);
        await poll(() => reopen.mock.calls.length > 0);
        await reopen.mock.results[0]?.value;
        expect(load).toHaveBeenCalledTimes(1);
        expect(resume.mock.calls).toEqual([[sid, process.cwd()]]);
        const after = h.sessions.openStates().find((s) => s.sessionId === sid);
        expect(after?.items).toEqual(retained?.items);
        expect(h.sessions.isSubagent('resume-child')).toBe(true);
        expect(after?.queue).toHaveLength(1);
        expect(after?.seq).toBeGreaterThan(before.seq);
        expect(after?.currentMode).toBe('plan');
        expect(after?.configOptions).toEqual(before.configOptions.slice(0, 1));
        expect(messages).toContainEqual({ type: 'session.snapshot', state: after });
        expect(messages).not.toContainEqual(
          expect.objectContaining({ event: { type: 'loading', loading: true } }),
        );
        const refreshed = await h.sessions.open(sid, process.cwd());
        expect(transcript(refreshed)).toEqual(transcript(before));
        expect(load.mock.calls).toEqual([
          [sid, process.cwd()],
          [sid, process.cwd()],
        ]);
        expect(resume).toHaveBeenCalledTimes(1);
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('replays a rewound session rather than resuming its stale transcript', async () => {
    vi.stubEnv('FAKE_AGENT_RESUME', '1');
    try {
      await withAgent(async (h) => {
        const { sessionId, cwd } = await h.sessions.create(process.cwd());
        expect(h.agent.agentInfo?.caps.resumeSession).toBe(true);
        const load = vi.spyOn(h.agent, 'loadSession');
        const resume = vi.spyOn(h.agent, 'resumeSession');
        for (const summary of ['keep', 'remove']) {
          await h.sessions.prompt(sessionId, [{ type: 'text', text: `STEP_FIXTURE ${summary}` }]);
        }
        const [, target] = await h.sessions.listSteps(sessionId);
        if (!target) throw new Error('missing step to rewind');
        const { previewId } = await h.sessions.previewRevert(sessionId, target.id);

        await expect(h.sessions.revertStep(sessionId, previewId)).resolves.toEqual({ issues: [] });
        expect(load.mock.calls).toEqual([[sessionId, cwd]]);
        expect(resume).not.toHaveBeenCalled();
        const state = h.sessions.openStates().find((entry) => entry.sessionId === sessionId);
        expect(state?.items.filter((item) => item.kind === 'agent')).toMatchObject([
          { text: 'Done: keep' },
        ]);
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each(['success', 'fail'])(
    'routes known child messages before resume returns (%s)',
    async (result) => {
      vi.stubEnv('FAKE_AGENT_RESUME', '1');
      vi.stubEnv('FAKE_AGENT_RESUME_CHILD_UPDATE', result);
      try {
        await withAgent(async (h) => {
          const sid = 'recover-resume-notification';
          const child = `${sid}-child`;
          await h.sessions.open(sid, process.cwd());
          h.sessions.handleNotification({
            sessionId: sid,
            update: { sessionUpdate: 'subagent_update', sessionId: child, title: 'Reviewer' },
          });
          const messages: ServerMessage[] = [];
          h.sessions.onEvent((m) => messages.push(m));
          const reopen = vi.spyOn(h.sessions, 'reopenAll');
          h.agent.restart();
          expect(h.sessions.isSubagent(child)).toBe(false);
          await poll(() => reopen.mock.calls.length > 0);
          await reopen.mock.results[0]?.value;
          expect(messages).toContainEqual(
            expect.objectContaining({
              type: 'session.event',
              sessionId: sid,
              event: {
                type: 'childEvent',
                path: [child],
                event: expect.objectContaining({ type: 'agentChunk', text: 'Reply during resume' }),
              },
            }),
          );
          expect(h.sessions.isSubagent(child)).toBe(result === 'success');
        });
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );
});

describe('devin-pocket server', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await boot();
  }, 30_000);
  afterAll(async () => {
    await h.stop();
  });

  it('ws hello on connect', async () => {
    const c = wsClient(h.port);
    const hello = await c.waitFor((m) => m.type === 'hello');
    expect(hello.type).toBe('hello');
    c.ws.close();
  });

  it('updates and broadcasts the machine policy over websocket', async () => {
    const c = wsClient(h.port);
    try {
      const hello = await c.waitFor((m) => m.type === 'hello');
      if (hello.type !== 'hello') throw new Error('missing hello');
      const original = hello.settings.machinePolicy;
      c.send(
        {
          type: 'machinePolicy.set',
          policy: { allowSetMode: true, allowedModes: ['smart', 'bypass'] },
        },
        'policy-1',
      );
      expect(await c.waitFor((m) => m.type === 'ack' && m.id === 'policy-1')).toMatchObject({
        type: 'ack',
        ok: true,
        result: { allowSetMode: true, allowedModes: ['smart', 'bypass'] },
      });
      const settings = await c.waitFor((m) => m.type === 'settings');
      if (settings.type !== 'settings') throw new Error('missing settings');
      expect(settings.settings.machinePolicy).toMatchObject({
        allowCreateSessions: true,
        allowSetMode: true,
        allowedModes: ['smart', 'bypass'],
      });
      expect(
        JSON.parse(readFileSync(path.join(tmp, 'devin-pocket/machine-policy.json'), 'utf8')),
      ).toMatchObject({ allowSetMode: true });
      c.send({ type: 'machinePolicy.set', policy: original }, 'policy-reset');
      await c.waitFor((m) => m.type === 'ack' && m.id === 'policy-reset');
    } finally {
      c.ws.close();
    }
  });

  it('does not limit UI websocket mode changes with the machine policy', async () => {
    const c = wsClient(h.port);
    let sessionId: string | undefined;
    try {
      const hello = await c.waitFor((m) => m.type === 'hello');
      if (hello.type !== 'hello') throw new Error('missing hello');
      const original = hello.settings.machinePolicy;
      c.send(
        { type: 'machinePolicy.set', policy: { allowSetMode: false, allowedModes: [] } },
        'policy-ui-off',
      );
      await c.waitFor((m) => m.type === 'ack' && m.id === 'policy-ui-off');

      c.send({ type: 'session.new', cwd: process.cwd() }, 'ui-policy-session');
      const created = await c.waitFor((m) => m.type === 'ack' && m.id === 'ui-policy-session');
      if (created.type !== 'ack' || !created.ok) throw new Error('session create failed');
      sessionId = (created.result as SessionState).sessionId;

      c.send({ type: 'mode.set', sessionId, modeId: 'bypass' }, 'ui-bypass');
      expect(await c.waitFor((m) => m.type === 'ack' && m.id === 'ui-bypass')).toMatchObject({
        type: 'ack',
        ok: true,
      });
      expect(h.sessions.openStates().find((s) => s.sessionId === sessionId)?.currentMode).toBe(
        'bypass',
      );

      c.send({ type: 'mode.set', sessionId, modeId: 'normal' }, 'ui-normal');
      await c.waitFor((m) => m.type === 'ack' && m.id === 'ui-normal');
      c.send({ type: 'machinePolicy.set', policy: original }, 'policy-ui-restore');
      await c.waitFor((m) => m.type === 'ack' && m.id === 'policy-ui-restore');
    } finally {
      if (sessionId) c.send({ type: 'session.close', sessionId }, 'ui-policy-close');
      c.ws.close();
    }
  });

  it.each([
    { name: 'a 2 MiB image', sizes: [2 * 1024 * 1024] },
    { name: 'two 10 MiB images in one prompt', sizes: [10 * 1024 * 1024, 10 * 1024 * 1024] },
  ])('forwards $name from WebSocket to ACP intact', async ({ sizes }) => {
    const c = wsClient(h.port);
    try {
      await c.waitFor((m) => m.type === 'hello');
      c.send({ type: 'session.new', cwd: process.cwd() });
      const snapshot = await c.waitFor((m) => m.type === 'session.snapshot');
      if (snapshot.type !== 'session.snapshot') throw new Error('expected snapshot');
      const { sessionId } = snapshot.state;
      const images = sizes.map((size, index) => {
        const bytes = Buffer.alloc(size, 0xff - index);
        return {
          block: { type: 'image' as const, mimeType: 'image/jpeg', data: bytes.toString('base64') },
          digest: createHash('sha256').update(bytes).digest('hex'),
        };
      });
      const expected = images.map(({ digest }) => `Received image/jpeg ${digest}`).join('\n');
      c.send(
        {
          type: 'prompt.enqueue',
          sessionId,
          blocks: [{ type: 'text', text: 'REPORT_IMAGE' }, ...images.map(({ block }) => block)],
        },
        'large-image',
      );
      expect(await c.waitFor((m) => m.type === 'ack' && m.id === 'large-image')).toMatchObject({
        ok: true,
      });
      await c.waitFor(
        (m) =>
          m.type === 'session.event' &&
          m.sessionId === sessionId &&
          m.event.type === 'agentChunk' &&
          m.event.text === expected,
      );
      const ended = await c.waitFor(
        (m) =>
          m.type === 'session.event' && m.sessionId === sessionId && m.event.type === 'turnEnded',
      );
      expect(ended).toMatchObject({ event: { stopReason: 'end_turn' } });
      expect(h.agent.status.phase).toBe('ready');
      c.send({ type: 'session.close', sessionId }, 'close-image-session');
      await c.waitFor((m) => m.type === 'ack' && m.id === 'close-image-session');
    } finally {
      c.ws.close();
    }
  });

  it('rejects image budget violations without closing the WebSocket', async () => {
    const c = wsClient(h.port);
    const image = (bytes: number) => ({
      type: 'image' as const,
      mimeType: 'image/png',
      data: Buffer.alloc(bytes).toString('base64'),
    });
    const commands = [
      {
        type: 'prompt',
        blocks: [image(MAX_IMAGE_BYTES + 1)],
        error: 'Image exceeds 10 MiB',
      },
      {
        type: 'prompt.enqueue',
        blocks: Array.from({ length: MAX_PROMPT_IMAGES + 1 }, () => image(1)),
        error: 'Maximum 8 images per prompt',
      },
      {
        type: 'prompt.update',
        blocks: [image(MAX_IMAGE_BYTES), image(MAX_PROMPT_IMAGE_BYTES - MAX_IMAGE_BYTES), image(1)],
        error: 'Prompt images exceed 20 MiB total',
      },
    ] satisfies {
      type: 'prompt' | 'prompt.enqueue' | 'prompt.update';
      blocks: ReturnType<typeof image>[];
      error: string;
    }[];
    try {
      await c.waitFor((m) => m.type === 'hello');
      for (const { type, blocks, error } of commands) {
        c.send({ type, sessionId: 'unused', id: 'unused', blocks }, type);
        expect(await c.waitFor((m) => m.type === 'ack' && m.id === type)).toMatchObject({
          ok: false,
          error,
        });
      }
      expect(c.ws.readyState).toBe(WebSocket.OPEN);
    } finally {
      c.ws.close();
    }
  });

  it('closes a WebSocket that sends more than the transport limit', async () => {
    const c = wsClient(h.port);
    try {
      await c.waitFor((m) => m.type === 'hello');
      const closed = once(c.ws, 'close');
      c.ws.send(Buffer.alloc(MAX_WS_PAYLOAD_BYTES + 1));
      const [code] = await closed;
      expect(code).toBe(1009);
    } finally {
      c.ws.terminate();
    }
  });

  it('session.new → snapshot + configOptions + modes', async () => {
    const c = wsClient(h.port);
    await c.waitFor((m) => m.type === 'hello');
    c.send({ type: 'session.new', cwd: process.cwd() }, 'new-1');
    const ack = await c.waitFor((m) => m.type === 'ack' && m.id === 'new-1');
    expect(ack.type === 'ack' && ack.ok).toBe(true);
    await c.waitFor((m) => m.type === 'session.snapshot');
    c.ws.close();
  });

  it('session.new rejects an invalid folder before invoking ACP', async () => {
    const c = wsClient(h.port);
    await c.waitFor((m) => m.type === 'hello');
    const before = h.sessions.openStates().length;
    c.send({ type: 'session.new', cwd: 'relative/path' }, 'invalid-folder');
    const ack = await c.waitFor((m) => m.type === 'ack' && m.id === 'invalid-folder');
    expect(ack).toMatchObject({ ok: false, error: 'invalid_cwd' });
    expect(h.sessions.openStates()).toHaveLength(before);
    c.ws.close();
  });

  it('prompt → stream events → permission → turnEnded', async () => {
    const c = wsClient(h.port);
    await c.waitFor((m) => m.type === 'hello');
    c.send({ type: 'session.new', cwd: process.cwd() }, 'new-2');
    const snapMsg = await c.waitFor((m) => m.type === 'session.snapshot');
    if (snapMsg.type !== 'session.snapshot') throw new Error('bad');
    const snap = snapMsg.state;
    c.send(
      { type: 'prompt', sessionId: snap.sessionId, blocks: [{ type: 'text', text: 'hello' }] },
      'p-1',
    );
    const perm = await c.waitFor(
      (m) => m.type === 'session.event' && m.event.type === 'permissionRequested',
    );
    if (perm.type !== 'session.event' || perm.event.type !== 'permissionRequested')
      throw new Error('bad');
    c.send(
      {
        type: 'permission.respond',
        sessionId: snap.sessionId,
        requestId: perm.event.request.requestId,
        outcome: { kind: 'selected', optionId: 'opt-allow' },
      },
      'perm-1',
    );
    await c.waitFor((m) => m.type === 'session.event' && m.event.type === 'turnEnded', 20_000);
    const s = h.sessions.openStates().find((x) => x.sessionId === snap.sessionId)!;
    expect(s.turn).toBe('idle');
    expect(s.items.some((i) => i.kind === 'agent')).toBe(true);
    expect(s.turnStats.length).toBeGreaterThan(0);
    c.ws.close();
  });

  it('negotiates plans and subagents, isolating child updates from the parent transcript', async () => {
    const c = wsClient(h.port);
    await c.waitFor((m) => m.type === 'hello');
    c.send({ type: 'session.new', cwd: process.cwd() });
    const snap = await c.waitFor((m) => m.type === 'session.snapshot');
    if (snap.type !== 'session.snapshot') throw new Error('expected session snapshot');
    const { sessionId } = snap.state;
    const childId = `${sessionId}-review`;
    try {
      c.send({ type: 'prompt', sessionId, blocks: [{ type: 'text', text: 'ACP_DELEGATE' }] });
      await c.waitFor(
        (m) =>
          m.type === 'session.event' && m.sessionId === sessionId && m.event.type === 'turnEnded',
      );
      const state = h.sessions.openStates().find((s) => s.sessionId === sessionId);
      expect(state?.plans).toMatchObject([{ id: 'review', kind: 'items' }]);
      expect(state?.items.map((i) => i.kind)).toEqual(['user', 'subagent']);
      expect(state?.items[1]).toMatchObject({
        title: 'Revisor de documentación',
        activity: { state: 'idle', stopReason: 'end_turn' },
        child: {
          sessionId: childId,
          items: [
            {
              kind: 'sessionMessage',
              blocks: [{ type: 'text', text: 'Comprueba los enlaces de la guía.' }],
            },
            { kind: 'agent', text: 'Los enlaces de la guía están actualizados.' },
          ],
        },
      });
      expect(h.sessions.openStates().some((s) => s.sessionId === childId)).toBe(false);
      c.send({ type: 'session.open', cwd: process.cwd(), sessionId: childId }, 'open-child');
      expect(await c.waitFor((m) => m.type === 'ack' && m.id === 'open-child')).toMatchObject({
        ok: false,
        error: 'subagent sessions are read-only',
      });
      c.send({ type: 'prompt', sessionId, blocks: [{ type: 'text', text: 'ACP_REMOVE_PLAN' }] });
      await c.waitFor(
        (m) =>
          m.type === 'session.event' && m.sessionId === sessionId && m.event.type === 'planRemoved',
      );
      expect(h.sessions.openStates().find((s) => s.sessionId === sessionId)?.plans).toEqual([]);
    } finally {
      c.ws.close();
    }
  });

  it('does not advertise a closed session after late ACP updates on reconnect', async () => {
    const { sessionId } = await h.sessions.create(process.cwd());
    h.sessions.close(sessionId);
    h.sessions.handleNotification({
      sessionId,
      update: { sessionUpdate: 'subagent_update', sessionId: 'late-child', title: 'Late child' },
    });
    h.sessions.handleNotification({
      sessionId,
      update: {
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: 'Late reply' },
      },
    });

    const c = wsClient(h.port);
    try {
      const hello = await c.waitFor((m) => m.type === 'hello');
      if (hello.type !== 'hello') throw new Error('expected hello');
      expect(hello.open.some((s) => s.sessionId === sessionId)).toBe(false);
      expect(h.sessions.isSubagent('late-child')).toBe(false);

      await h.sessions.open(sessionId, process.cwd());
      const reopened = h.sessions.openStates().find((s) => s.sessionId === sessionId);
      expect(reopened?.items[0]).toMatchObject({ kind: 'user' });
      expect(reopened?.items.some((item) => item.kind === 'subagent')).toBe(false);
    } finally {
      c.ws.close();
    }
  });

  it('cancels only the confirmed subagent’s pending permission and elicitation', async () => {
    const { sessionId } = await h.sessions.create(process.cwd());
    const childId = `${sessionId}-child`;
    const siblingId = `${sessionId}-sibling`;
    const reportChild = (
      id: string,
      state: Extract<SessionUpdate, { sessionUpdate: 'subagent_update' }>['state'],
    ) =>
      h.sessions.handleNotification({
        sessionId,
        update: { sessionUpdate: 'subagent_update', sessionId: id, state },
      });
    const childState = (id: string) =>
      h.sessions
        .openStates()
        .find((s) => s.sessionId === sessionId)
        ?.items.find((item) => item.kind === 'subagent' && item.child.sessionId === id);
    const requestPermission = (id: string) =>
      h.sessions.requestPermission(id, {
        sessionId: id,
        toolCall: { toolCallId: 'tool' },
        options: [{ optionId: 'allow', kind: 'allow_once', name: 'Allow' }],
      });

    try {
      reportChild(childId, { state: 'requires_action' });
      reportChild(siblingId, { state: 'requires_action' });
      const permission = requestPermission(childId);
      const siblingPermission = requestPermission(siblingId);
      const elicitation = h.sessions.requestElicitation({
        sessionId: childId,
        mode: 'form',
        message: 'Confirm',
        requestedSchema: { type: 'object', properties: {} },
      });

      reportChild(childId, { state: 'unknown' });
      expect(childState(childId)).toMatchObject({
        child: { permission: expect.any(Object), elicitation: expect.any(Object) },
      });

      reportChild(childId, { state: 'idle', stopReason: 'cancelled' });
      expect(childState(childId)).toMatchObject({
        child: { permission: undefined, elicitation: undefined },
      });
      expect(await permission).toEqual({ outcome: { outcome: 'cancelled' } });
      expect(await elicitation).toEqual({ action: 'cancel' });

      const sibling = childState(siblingId);
      if (sibling?.kind !== 'subagent' || !sibling.child.permission)
        throw new Error('missing sibling permission');
      expect(
        h.sessions.respondPermission(sibling.child.permission.requestId, {
          kind: 'selected',
          optionId: 'allow',
        }),
      ).toBe(true);
      expect(await siblingPermission).toEqual({
        outcome: { outcome: 'selected', optionId: 'allow' },
      });
    } finally {
      h.sessions.close(sessionId);
    }
  });

  it('elicitation form → respond → agent gets the content', async () => {
    const c = wsClient(h.port);
    await c.waitFor((m) => m.type === 'hello');
    c.send({ type: 'session.new', cwd: process.cwd() }, 'new-elic');
    const snapMsg = await c.waitFor((m) => m.type === 'session.snapshot');
    if (snapMsg.type !== 'session.snapshot') throw new Error('bad');
    const snap = snapMsg.state;
    c.send(
      {
        type: 'prompt',
        sessionId: snap.sessionId,
        blocks: [{ type: 'text', text: 'ELICIT_FORM' }],
      },
      'elic-1',
    );
    const req = await c.waitFor(
      (m) => m.type === 'session.event' && m.event.type === 'elicitationRequested',
    );
    if (req.type !== 'session.event' || req.event.type !== 'elicitationRequested')
      throw new Error('bad');
    expect(req.event.request.schema.properties?.color).toBeTruthy();
    c.send(
      {
        type: 'elicitation.respond',
        sessionId: snap.sessionId,
        requestId: req.event.request.requestId,
        response: {
          action: 'accept',
          content: { color: 'green', name: 'pocket', fast: true, tags: ['a'] },
        },
      },
      'elic-2',
    );
    await c.waitFor((m) => m.type === 'session.event' && m.event.type === 'elicitationResolved');
    await c.waitFor(
      (m) =>
        m.type === 'session.event' &&
        m.event.type === 'agentChunk' &&
        m.event.text.includes('"action":"accept"'),
      20_000,
    );
    c.ws.close();
  });

  it('negotiates steps and forks or previews and rewinds authoritative history', async () => {
    const c = wsClient(h.port);
    try {
      await c.waitFor((m) => m.type === 'hello');
      expect(h.agent.agentInfo?.caps.stepPicker).toBe(true);
      let requestId = 0;
      const request = async (command: ClientEnvelope['cmd']) => {
        const id = `steps-${++requestId}`;
        c.send(command, id);
        const ack = await c.waitFor((m) => m.type === 'ack' && m.id === id);
        if (ack.type !== 'ack') throw new Error('bad acknowledgment');
        return ack;
      };
      const ok = async (command: ClientEnvelope['cmd']) => {
        const ack = await request(command);
        if (!ack.ok) throw new Error(ack.error);
        return ack.result;
      };
      const { sessionId } = (await ok({ type: 'session.new', cwd: process.cwd() })) as SessionState;
      const list = () => ok({ type: 'steps.list', sessionId }) as Promise<ConversationStep[]>;
      expect(await list()).toEqual([]);
      for (const summary of ['prepare', 'edit', 'conflict']) {
        await ok({
          type: 'prompt',
          sessionId,
          blocks: [{ type: 'text', text: `STEP_FIXTURE ${summary}` }],
        });
        if (summary === 'prepare') {
          await ok({ type: 'aside.ask', sessionId, question: 'What did we prepare?' });
          await c.waitFor(
            (m) =>
              m.type === 'session.event' &&
              m.sessionId === sessionId &&
              m.event.type === 'asideEnded',
          );
        }
      }
      const [prepare, edit, conflict] = await list();
      if (!prepare || !edit || !conflict) throw new Error('expected three steps');
      const messageIds = (id: string) =>
        h.sessions
          .openStates()
          .find((s) => s.sessionId === id)
          ?.items.filter((item) => item.kind === 'user')
          .map((item) => item.userMessageId);
      const ids = [prepare, edit, conflict].map((step) => step.userMessageId);
      expect(ids).toEqual([expect.any(String), expect.any(String), expect.any(String)]);
      expect(messageIds(sessionId)).toEqual(ids);
      expect([prepare, edit, conflict].map((step) => [step.stepNumber, step.summary])).toEqual([
        [1, 'prepare'],
        [2, 'edit'],
        [3, 'conflict'],
      ]);

      const missing = await request({ type: 'steps.fork', sessionId, stepId: 'stale' });
      expect(missing).toMatchObject({ ok: false, error: 'step is no longer available to fork' });
      const fork = (await ok({ type: 'steps.fork', sessionId, stepId: prepare.id })) as {
        sessionId: string;
      };
      expect(fork.sessionId).not.toBe(sessionId);
      expect(await ok({ type: 'steps.list', sessionId: fork.sessionId })).toEqual([prepare]);
      expect(messageIds(fork.sessionId)).toEqual([prepare.userMessageId]);
      expect(await list()).toEqual([prepare, edit, conflict]);

      const preview = (stepId: string) =>
        ok({ type: 'steps.preview', sessionId, stepId }) as Promise<RevertPreview>;
      const blocked = await preview(conflict.id);
      expect(blocked.conflicts).toEqual(['File changed after the step']);
      expect(
        await request({ type: 'steps.revert', sessionId, previewId: blocked.previewId }),
      ).toMatchObject({ ok: false });
      const pending = await preview(edit.id);
      expect(pending.fileActions).toEqual([{ path: 'src/index.ts', type: 'restore' }]);
      expect(pending.warnings).toEqual(['External action cannot be undone']);
      expect(await list()).toEqual([prepare, edit, conflict]);
      const before = h.sessions.openStates().find((s) => s.sessionId === sessionId);
      if (!before) throw new Error('session missing before revert');
      expect(before.aside).toMatchObject({
        question: 'What did we prepare?',
        answer: 'Side answer: What did we prepare?',
        status: 'done',
      });
      expect(await ok({ type: 'steps.revert', sessionId, previewId: pending.previewId })).toEqual({
        issues: [],
      });
      const after = h.sessions.openStates().find((s) => s.sessionId === sessionId);
      if (!after) throw new Error('session missing after revert');
      expect(after.aside).toEqual(before.aside);
      expect(after.seq).toBeGreaterThan(before.seq);
      expect(after.items.filter((i) => i.kind === 'agent')).toMatchObject([
        { text: 'Done: prepare' },
      ]);
      expect(await list()).toEqual([prepare]);
      expect(messageIds(sessionId)).toEqual([prepare.userMessageId]);
      expect(
        await request({ type: 'steps.revert', sessionId, previewId: pending.previewId }),
      ).toMatchObject({ ok: false });
    } finally {
      c.ws.close();
    }
  });

  it('does not dispatch step RPCs to an agent that omits the capability', async () => {
    process.env.FAKE_AGENT_NO_STEP_PICKER = '1';
    const legacy = await boot().finally(() => {
      delete process.env.FAKE_AGENT_NO_STEP_PICKER;
    });
    try {
      expect(legacy.agent.agentInfo?.caps.stepPicker).toBe(false);
      const session = await legacy.sessions.create(process.cwd());
      await expect(legacy.sessions.listSteps(session.sessionId)).rejects.toThrow(
        'step picker is not supported',
      );
    } finally {
      await legacy.stop();
    }
  });

  it('sends queued messages in order after the active turn finishes', async () => {
    const c = wsClient(h.port);
    await c.waitFor((m) => m.type === 'hello');
    c.send({ type: 'session.new', cwd: process.cwd() }, 'serial-new');
    const snap = await c.waitFor((m) => m.type === 'session.snapshot');
    if (snap.type !== 'session.snapshot') throw new Error('missing snapshot');
    const sid = snap.state.sessionId;
    c.send(
      { type: 'prompt.enqueue', sessionId: sid, blocks: [{ type: 'text', text: 'QUEUE_SHORT' }] },
      'serial-1',
    );
    await c.waitFor(
      (m) => m.type === 'session.event' && m.sessionId === sid && m.event.type === 'turnStarted',
    );
    c.send(
      {
        type: 'prompt.enqueue',
        sessionId: sid,
        blocks: [{ type: 'text', text: 'QUEUE_RESULT_auto' }],
      },
      'serial-2',
    );
    await c.waitFor((m) => m.type === 'ack' && m.id === 'serial-2');
    expect(h.sessions.openStates().find((s) => s.sessionId === sid)?.queue).toHaveLength(1);
    await c.waitFor(
      (m) =>
        m.type === 'session.event' &&
        m.sessionId === sid &&
        m.event.type === 'agentChunk' &&
        m.event.text.includes('QUEUE_RESULT_auto'),
    );
    const events = c.msgs.filter((m) => m.type === 'session.event' && m.sessionId === sid);
    const firstEnd = events.findIndex(
      (m) => m.type === 'session.event' && m.event.type === 'turnEnded',
    );
    const secondStart = events.findIndex(
      (m, i) => i > firstEnd && m.type === 'session.event' && m.event.type === 'turnStarted',
    );
    expect(firstEnd).toBeGreaterThan(0);
    expect(secondStart).toBeGreaterThan(firstEnd);
    c.ws.close();
  });

  it('immediate enqueue steers into the active turn without waiting in queue', async () => {
    const c = wsClient(h.port);
    await c.waitFor((m) => m.type === 'hello');
    c.send({ type: 'session.new', cwd: process.cwd() }, 'direct-new');
    const snap = await c.waitFor((m) => m.type === 'session.snapshot');
    if (snap.type !== 'session.snapshot') throw new Error('missing snapshot');
    const sid = snap.state.sessionId;
    c.send(
      { type: 'prompt.enqueue', sessionId: sid, blocks: [{ type: 'text', text: 'QUEUE_HOLD' }] },
      'direct-hold',
    );
    await c.waitFor(
      (m) => m.type === 'session.event' && m.sessionId === sid && m.event.type === 'turnStarted',
    );

    c.send(
      {
        type: 'prompt.enqueue',
        sessionId: sid,
        blocks: [{ type: 'text', text: 'STEER_SLOW_1200' }],
        immediate: true,
      },
      'direct-send',
    );
    const ack = await c.waitFor((m) => m.type === 'ack' && m.id === 'direct-send');
    expect(ack.type === 'ack' && ack.ok).toBe(true);
    expect(h.sessions.openStates().find((s) => s.sessionId === sid)?.queue).toHaveLength(0);
    await poll(
      () =>
        h.sessions
          .openStates()
          .find((s) => s.sessionId === sid)
          ?.items.some((i) => i.kind === 'agent' && i.text.includes('Completed STEER_SLOW_1200')) ??
        false,
    );
    c.ws.close();
  });

  it('immediate enqueue jumps a paused queue instead of starting older prompts first', async () => {
    const c = wsClient(h.port);
    await c.waitFor((m) => m.type === 'hello');
    c.send({ type: 'session.new', cwd: process.cwd() }, 'jump-new');
    const snap = await c.waitFor((m) => m.type === 'session.snapshot');
    if (snap.type !== 'session.snapshot') throw new Error('missing snapshot');
    const sid = snap.state.sessionId;
    c.send(
      { type: 'prompt.enqueue', sessionId: sid, blocks: [{ type: 'text', text: 'QUEUE_HOLD' }] },
      'jump-hold',
    );
    await c.waitFor(
      (m) => m.type === 'session.event' && m.sessionId === sid && m.event.type === 'turnStarted',
    );
    for (const [text, id] of [
      ['QUEUE_RESULT_old_one', 'jump-old-1'],
      ['QUEUE_RESULT_old_two', 'jump-old-2'],
    ] as const) {
      c.send({ type: 'prompt.enqueue', sessionId: sid, blocks: [{ type: 'text', text }] }, id);
      await c.waitFor((m) => m.type === 'ack' && m.id === id);
    }
    c.send({ type: 'cancel', sessionId: sid }, 'jump-cancel');
    await c.waitFor(
      (m) =>
        m.type === 'session.event' &&
        m.sessionId === sid &&
        m.event.type === 'turnEnded' &&
        m.event.stopReason === 'cancelled',
    );
    await poll(() => h.sessions.openStates().find((s) => s.sessionId === sid)?.turn === 'idle');
    expect(h.sessions.openStates().find((s) => s.sessionId === sid)?.queue).toHaveLength(2);

    c.send(
      {
        type: 'prompt.enqueue',
        sessionId: sid,
        blocks: [{ type: 'text', text: 'QUEUE_RESULT_direct_first' }],
        immediate: true,
      },
      'jump-direct',
    );
    const ack = await c.waitFor((m) => m.type === 'ack' && m.id === 'jump-direct');
    expect(ack.type === 'ack' && ack.ok).toBe(true);
    await poll(
      () =>
        h.sessions
          .openStates()
          .find((s) => s.sessionId === sid)
          ?.items.some(
            (i) =>
              i.kind === 'user' &&
              i.blocks.some((b) => b.type === 'text' && b.text === 'QUEUE_RESULT_direct_first'),
          ) ?? false,
    );
    const userTexts = (h.sessions.openStates().find((s) => s.sessionId === sid)?.items ?? [])
      .filter((i) => i.kind === 'user')
      .flatMap((i) => i.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])));
    expect(userTexts[0]).toBe('QUEUE_HOLD');
    expect(userTexts[1]).toBe('QUEUE_RESULT_direct_first');
    c.ws.close();
  });

  it('immediate enqueue bypasses a full waiting queue', async () => {
    const c = wsClient(h.port);
    await c.waitFor((m) => m.type === 'hello');
    c.send({ type: 'session.new', cwd: process.cwd() }, 'full-new');
    const snap = await c.waitFor((m) => m.type === 'session.snapshot');
    if (snap.type !== 'session.snapshot') throw new Error('missing snapshot');
    const sid = snap.state.sessionId;
    c.send(
      { type: 'prompt.enqueue', sessionId: sid, blocks: [{ type: 'text', text: 'QUEUE_HOLD' }] },
      'full-hold',
    );
    await c.waitFor(
      (m) => m.type === 'session.event' && m.sessionId === sid && m.event.type === 'turnStarted',
    );
    for (let i = 0; i < 10; i++) {
      const id = `full-${i}`;
      c.send(
        {
          type: 'prompt.enqueue',
          sessionId: sid,
          blocks: [{ type: 'text', text: `QUEUE_RESULT_fill_${i}` }],
        },
        id,
      );
      await c.waitFor((m) => m.type === 'ack' && m.id === id);
    }

    c.send(
      {
        type: 'prompt.enqueue',
        sessionId: sid,
        blocks: [{ type: 'text', text: 'STEER_SLOW_1200' }],
        immediate: true,
      },
      'full-direct',
    );
    const ack = await c.waitFor((m) => m.type === 'ack' && m.id === 'full-direct');
    expect(ack.type === 'ack' && ack.ok).toBe(true);
    expect(h.sessions.openStates().find((s) => s.sessionId === sid)?.queue).toHaveLength(10);
    await poll(
      () =>
        h.sessions
          .openStates()
          .find((s) => s.sessionId === sid)
          ?.items.some((i) => i.kind === 'agent' && i.text.includes('Completed STEER_SLOW_1200')) ??
        false,
    );
    c.ws.close();
  });

  it('immediate enqueue survives a slow cancellation on legacy agents', async () => {
    const info = h.agent.agentInfo;
    if (!info) throw new Error('missing agent info');
    const spy = vi.spyOn(h.agent, 'agentInfo', 'get').mockReturnValue({
      ...info,
      caps: { ...info.caps, midTurnPrompts: false },
    });
    try {
      const c = wsClient(h.port);
      await c.waitFor((m) => m.type === 'hello');
      c.send({ type: 'session.new', cwd: process.cwd() }, 'slow-cancel-new');
      const snap = await c.waitFor((m) => m.type === 'session.snapshot');
      if (snap.type !== 'session.snapshot') throw new Error('missing snapshot');
      const sid = snap.state.sessionId;
      c.send(
        {
          type: 'prompt.enqueue',
          sessionId: sid,
          blocks: [{ type: 'text', text: 'QUEUE_SLOW_CANCEL' }],
        },
        'slow-cancel-hold',
      );
      await c.waitFor(
        (m) => m.type === 'session.event' && m.sessionId === sid && m.event.type === 'turnStarted',
      );

      const started = Date.now();
      c.send(
        {
          type: 'prompt.enqueue',
          sessionId: sid,
          blocks: [{ type: 'text', text: 'QUEUE_RESULT_after_slow_cancel' }],
          immediate: true,
        },
        'slow-cancel-direct',
      );
      const ack = await c.waitFor((m) => m.type === 'ack' && m.id === 'slow-cancel-direct');
      expect(ack.type === 'ack' && ack.ok).toBe(true);
      expect(Date.now() - started).toBeLessThan(2000);
      expect(h.sessions.openStates().find((s) => s.sessionId === sid)?.queue).toHaveLength(1);
      expect(h.sessions.openStates().find((s) => s.sessionId === sid)?.turn).toBe('working');

      await c.waitFor(
        (m) =>
          m.type === 'session.event' &&
          m.sessionId === sid &&
          m.event.type === 'turnEnded' &&
          m.event.stopReason === 'cancelled',
      );
      await poll(
        () =>
          h.sessions
            .openStates()
            .find((s) => s.sessionId === sid)
            ?.items.some(
              (i) =>
                i.kind === 'user' &&
                i.blocks.some(
                  (b) => b.type === 'text' && b.text === 'QUEUE_RESULT_after_slow_cancel',
                ),
            ) ?? false,
      );
      await poll(
        () =>
          h.sessions
            .openStates()
            .find((s) => s.sessionId === sid)
            ?.items.some(
              (i) =>
                i.kind === 'agent' && i.text.includes('Completed QUEUE_RESULT_after_slow_cancel'),
            ) ?? false,
      );
      expect(h.sessions.openStates().find((s) => s.sessionId === sid)?.queue).toHaveLength(0);
      c.ws.close();
    } finally {
      spy.mockRestore();
    }
  }, 12_000);

  it('queues across reconnects, supports editing/removal, and interrupts to send now', async () => {
    const c = wsClient(h.port);
    await c.waitFor((m) => m.type === 'hello');
    c.send({ type: 'session.new', cwd: process.cwd() }, 'queue-new');
    const snap = await c.waitFor((m) => m.type === 'session.snapshot');
    if (snap.type !== 'session.snapshot') throw new Error('missing snapshot');
    const sid = snap.state.sessionId;
    c.send(
      { type: 'prompt.enqueue', sessionId: sid, blocks: [{ type: 'text', text: 'QUEUE_HOLD' }] },
      'queue-hold',
    );
    await c.waitFor(
      (m) => m.type === 'session.event' && m.sessionId === sid && m.event.type === 'turnStarted',
    );
    c.send(
      {
        type: 'prompt.enqueue',
        sessionId: sid,
        blocks: [{ type: 'text', text: 'STEER_SLOW_1200' }],
      },
      'queue-first',
    );
    c.send(
      {
        type: 'prompt.enqueue',
        sessionId: sid,
        blocks: [{ type: 'text', text: 'QUEUE_RESULT_second' }],
      },
      'queue-second',
    );
    const second = await c.waitFor((m) => m.type === 'ack' && m.id === 'queue-second');
    if (second.type !== 'ack' || !second.ok) throw new Error('queue failed');
    const secondId = (second.result as { id: string }).id;
    const other = wsClient(h.port);
    const hello = await other.waitFor((m) => m.type === 'hello');
    if (hello.type !== 'hello') throw new Error('missing hello');
    expect(hello.open.find((s) => s.sessionId === sid)?.queue).toHaveLength(2);
    other.send({ type: 'prompt.remove', sessionId: sid, id: secondId }, 'queue-remove');
    const removed = await other.waitFor((m) => m.type === 'ack' && m.id === 'queue-remove');
    expect(removed.type === 'ack' && removed.ok).toBe(true);
    const first = await c.waitFor((m) => m.type === 'ack' && m.id === 'queue-first');
    if (first.type !== 'ack' || !first.ok) throw new Error('queue failed');
    const firstId = (first.result as { id: string }).id;
    c.send({ type: 'prompt.sendNow', sessionId: sid, id: firstId }, 'queue-now');
    await c.waitFor((m) => m.type === 'ack' && m.id === 'queue-now');
    await poll(
      () =>
        h.sessions
          .openStates()
          .find((s) => s.sessionId === sid)
          ?.items.some((i) => i.kind === 'agent' && i.text.includes('Completed STEER_SLOW_1200')) ??
        false,
    );
    const state = h.sessions.openStates().find((s) => s.sessionId === sid);
    expect(state?.queue).toHaveLength(0);
    expect(
      state?.items.some(
        (i) =>
          i.kind === 'user' &&
          i.blocks.some((b) => b.type === 'text' && b.text === 'QUEUE_RESULT_second'),
      ),
    ).toBe(false);
    // send-now steers into the running turn (midTurnPrompts) — one merged turn
    // ends exactly once (no cancel+resend pair); wait for it to wind down.
    await poll(
      () =>
        c.msgs.filter(
          (m) => m.type === 'session.event' && m.sessionId === sid && m.event.type === 'turnEnded',
        ).length >= 1,
    );
    // exactly one end — the steered message merged into the running turn
    // (cancel+resend would emit a second turnEnded).
    expect(
      c.msgs.filter(
        (m) => m.type === 'session.event' && m.sessionId === sid && m.event.type === 'turnEnded',
      ),
    ).toHaveLength(1);
    // the send-now ack is emitted at dispatch: the fake agent emits its
    // 'Completed' chunk right before resolving the steered prompt, so an ack
    // that awaited the merged turn would land after that chunk in the stream.
    const ackIdx = c.msgs.findIndex((m) => m.type === 'ack' && m.id === 'queue-now');
    const chunkIdx = c.msgs.findIndex(
      (m) =>
        m.type === 'session.event' &&
        m.event.type === 'agentChunk' &&
        m.event.text.includes('Completed STEER_SLOW_1200'),
    );
    const endIdx = c.msgs.findIndex(
      (m) => m.type === 'session.event' && m.sessionId === sid && m.event.type === 'turnEnded',
    );
    expect(ackIdx).toBeGreaterThanOrEqual(0);
    expect(chunkIdx).toBeGreaterThan(ackIdx);
    expect(endIdx).toBeGreaterThan(ackIdx);
    c.ws.close();
    other.ws.close();
  });

  it('prompt.update edits a queued message keeping its position', async () => {
    const c = wsClient(h.port);
    await c.waitFor((m) => m.type === 'hello');
    c.send({ type: 'session.new', cwd: process.cwd() }, 'upd-new');
    const created = await c.waitFor((m) => m.type === 'ack' && m.id === 'upd-new');
    if (created.type !== 'ack' || !created.ok) throw new Error('session.new failed');
    const sid = (created.result as { sessionId: string }).sessionId;
    c.send(
      { type: 'prompt.enqueue', sessionId: sid, blocks: [{ type: 'text', text: 'QUEUE_HOLD' }] },
      'upd-hold',
    );
    await c.waitFor(
      (m) => m.type === 'session.event' && m.sessionId === sid && m.event.type === 'turnStarted',
    );
    c.send(
      { type: 'prompt.enqueue', sessionId: sid, blocks: [{ type: 'text', text: 'ONE' }] },
      'upd-1',
    );
    c.send(
      { type: 'prompt.enqueue', sessionId: sid, blocks: [{ type: 'text', text: 'TWO' }] },
      'upd-2',
    );
    const a1 = await c.waitFor((m) => m.type === 'ack' && m.id === 'upd-1');
    const a2 = await c.waitFor((m) => m.type === 'ack' && m.id === 'upd-2');
    if (a1.type !== 'ack' || a2.type !== 'ack' || !a1.ok || !a2.ok)
      throw new Error('enqueue failed');
    const id1 = (a1.result as { id: string }).id;
    const id2 = (a2.result as { id: string }).id;

    c.send(
      {
        type: 'prompt.update',
        sessionId: sid,
        id: id2,
        blocks: [{ type: 'text', text: 'TWO_EDITED' }],
      },
      'upd-e',
    );
    const edited = await c.waitFor((m) => m.type === 'ack' && m.id === 'upd-e');
    expect(edited.type === 'ack' && edited.ok).toBe(true);
    const q = h.sessions.openStates().find((s) => s.sessionId === sid)?.queue ?? [];
    expect(q.map((i) => i.id)).toEqual([id1, id2]);
    expect(q[1]?.blocks[0]).toMatchObject({ type: 'text', text: 'TWO_EDITED' });

    c.send(
      {
        type: 'prompt.update',
        sessionId: sid,
        id: 'missing',
        blocks: [{ type: 'text', text: 'x' }],
      },
      'upd-404',
    );
    const missing = await c.waitFor((m) => m.type === 'ack' && m.id === 'upd-404');
    expect(missing.type === 'ack' && !missing.ok).toBe(true);

    c.send({ type: 'prompt.remove', sessionId: sid, id: id1 }, 'upd-r1');
    c.send({ type: 'prompt.remove', sessionId: sid, id: id2 }, 'upd-r2');
    await c.waitFor((m) => m.type === 'ack' && m.id === 'upd-r2');
    c.ws.close();
  });

  it('answers a side question without cancelling or mixing the active turn', async () => {
    const c = wsClient(h.port);
    await c.waitFor((m) => m.type === 'hello');
    c.send({ type: 'session.new', cwd: process.cwd() }, 'aside-new');
    const snap = await c.waitFor((m) => m.type === 'session.snapshot');
    if (snap.type !== 'session.snapshot') throw new Error('missing snapshot');
    const sid = snap.state.sessionId;
    await c.waitFor(
      (m) =>
        m.type === 'session.event' &&
        m.sessionId === sid &&
        m.event.type === 'commands' &&
        m.event.commands.some((command) => command.name === 'btw'),
    );
    c.send(
      { type: 'prompt.enqueue', sessionId: sid, blocks: [{ type: 'text', text: 'QUEUE_HOLD' }] },
      'aside-hold',
    );
    await c.waitFor(
      (m) =>
        m.type === 'session.event' &&
        m.sessionId === sid &&
        m.event.type === 'agentChunk' &&
        m.event.text.includes('Working on queued task'),
    );
    c.send({ type: 'aside.ask', sessionId: sid, question: '¿Cómo va?' }, 'aside-ask');
    const ack = await c.waitFor((m) => m.type === 'ack' && m.id === 'aside-ask');
    expect(ack.type === 'ack' && ack.ok).toBe(true);
    await c.waitFor(
      (m) => m.type === 'session.event' && m.sessionId === sid && m.event.type === 'asideEnded',
    );
    const state = h.sessions.openStates().find((s) => s.sessionId === sid);
    expect(state?.aside).toMatchObject({
      question: '¿Cómo va?',
      answer: 'Side answer: ¿Cómo va?',
      status: 'done',
    });
    expect(state?.turn).toBe('working');
    expect(state?.items.some((i) => i.kind === 'agent' && i.text.includes('Side answer'))).toBe(
      false,
    );
    expect(
      state?.items.some(
        (i) =>
          i.kind === 'user' && i.blocks.some((b) => b.type === 'text' && b.text.startsWith('/btw')),
      ),
    ).toBe(false);
    c.send({ type: 'cancel', sessionId: sid }, 'aside-stop');
    await c.waitFor(
      (m) => m.type === 'session.event' && m.sessionId === sid && m.event.type === 'turnEnded',
    );
    c.ws.close();
  });

  it('config.set thought_level', async () => {
    const c = wsClient(h.port);
    await c.waitFor((m) => m.type === 'hello');
    const s = h.sessions.openStates()[0]!;
    c.send(
      { type: 'config.set', sessionId: s.sessionId, configId: 'thought_level', value: 'medium' },
      'cfg-1',
    );
    const ack = await c.waitFor((m) => m.type === 'ack' && m.id === 'cfg-1');
    expect(ack.type === 'ack' && ack.ok).toBe(true);
    c.ws.close();
  });

  it('session list carries lock info', async () => {
    const list = await h.sessions.list(process.cwd());
    const locked = list.find((s) => s.sessionId === 'fake-session-newest');
    expect(locked?.locked).toBe(true);
    expect(locked?.lockHolderPid).toBe(4242);
  });

  it('can refresh the session inventory without broadcasting over the UI filter', async () => {
    let broadcasts = 0;
    const off = h.sessions.onEvent((message) => {
      if (message.type === 'sessions.list') broadcasts++;
    });
    await h.sessions.list(undefined, undefined, false);
    off();
    expect(broadcasts).toBe(0);
    expect(h.sessions.summaries().some((s) => s.sessionId === 'fake-session-newest')).toBe(true);
  });

  it('syncs the session list on ready and after create/delete', async () => {
    // auto-list ran when the agent became ready during boot()
    await poll(() => h.sessions.summaries().some((s) => s.sessionId === 'fake-session-newest'));
    const c = wsClient(h.port);
    const hello = await c.waitFor((m) => m.type === 'hello');
    if (hello.type !== 'hello') throw new Error('bad');
    expect(hello.sessions.some((s) => s.sessionId === 'fake-session-newest')).toBe(true);

    c.send({ type: 'session.new', cwd: process.cwd() }, 'nl-1');
    const ack = await c.waitFor((m) => m.type === 'ack' && m.id === 'nl-1');
    if (ack.type !== 'ack' || !ack.ok) throw new Error('bad');
    const sid = (ack.result as { sessionId: string }).sessionId;
    await c.waitFor(
      (m) => m.type === 'sessions.list' && m.sessions.some((s) => s.sessionId === sid),
    );
    c.send({ type: 'session.delete', sessionId: sid, cwd: process.cwd() }, 'nl-2');
    await c.waitFor(
      (m) => m.type === 'sessions.list' && !m.sessions.some((s) => s.sessionId === sid),
    );
    c.ws.close();
  });

  it('rename broadcasts the new title in sessions.list', async () => {
    const c = wsClient(h.port);
    await c.waitFor((m) => m.type === 'hello');
    c.send(
      { type: 'session.rename', sessionId: 'fake-session-newest', title: 'Renamed test' },
      'rn-1',
    );
    await c.waitFor((m) => m.type === 'ack' && m.id === 'rn-1');
    const list = await c.waitFor(
      (m) =>
        m.type === 'sessions.list' &&
        m.sessions.some((s) => s.sessionId === 'fake-session-newest' && s.title === 'Renamed test'),
    );
    expect(list.type).toBe('sessions.list');
    c.ws.close();
  });

  it('closing a session resolves its pending permission', async () => {
    const c = wsClient(h.port);
    await c.waitFor((m) => m.type === 'hello');
    c.send({ type: 'session.new', cwd: process.cwd() }, 'pc-1');
    const snap = await c.waitFor((m) => m.type === 'session.snapshot');
    if (snap.type !== 'session.snapshot') throw new Error('bad');
    const sid = snap.state.sessionId;
    c.send({ type: 'prompt', sessionId: sid, blocks: [{ type: 'text', text: 'hi' }] }, 'pc-2');
    await c.waitFor((m) => m.type === 'session.event' && m.event.type === 'permissionRequested');
    c.send({ type: 'session.close', sessionId: sid }, 'pc-3');
    // prompt RPC resolves (cancelled) instead of hanging forever
    const ack = await c.waitFor((m) => m.type === 'ack' && m.id === 'pc-2', 20_000);
    expect(ack.type === 'ack' && ack.ok).toBe(true);
    c.ws.close();
  });

  it('does not resume the queue after a cancelled (Stop) turn', async () => {
    const s = await h.sessions.create(process.cwd());
    const p = h.sessions
      .prompt(s.sessionId, [{ type: 'text', text: 'STOP_QUEUE_TEST' }])
      .catch((e) => ({ stopReason: `error:${(e as Error).message}` }));
    await poll(
      () => h.sessions.openStates().find((x) => x.sessionId === s.sessionId)?.turn === 'working',
    );
    h.sessions.enqueue(s.sessionId, [{ type: 'text', text: 'QUEUED_AFTER_STOP' }]);
    await h.sessions.cancel(s.sessionId);
    await p;
    // a buggy finally would drain the queue right here
    await new Promise((r) => setTimeout(r, 800));
    let state = h.sessions.openStates().find((x) => x.sessionId === s.sessionId);
    expect(state?.queue).toHaveLength(1);
    h.sessions.enqueue(s.sessionId, [{ type: 'text', text: 'APPENDED_AFTER_STOP' }]);
    await new Promise((r) => setTimeout(r, 800));
    state = h.sessions.openStates().find((x) => x.sessionId === s.sessionId);
    expect(state?.queue.map((item) => item.blocks[0])).toEqual([
      { type: 'text', text: 'QUEUED_AFTER_STOP' },
      { type: 'text', text: 'APPENDED_AFTER_STOP' },
    ]);
  });

  it('app-created sessions survive restart via the global session/list', async () => {
    const otherCwd = mkdtempSync(path.join(os.homedir(), '.devin-pocket-cwd-'));
    const s = await h.sessions.create(otherCwd);
    await h.sessions.rename(s.sessionId, 'Persisted session');
    // simulated restart: a fresh manager with no workspaces — only the
    // cwd-less session/list can return a session created under otherCwd
    const log2 = new Logger(path.join(tmp, `test2-${Date.now()}.log`));
    const m2 = new SessionManager(h.agent, [], log2);
    const list = await m2.list();
    const found = list.find((x) => x.sessionId === s.sessionId);
    expect(found).toBeTruthy();
    expect(found?.title).toBe('Persisted session');
    expect(found?.cwd).toBe(otherCwd);
    rmSync(otherCwd, { recursive: true, force: true });
  });

  it('catalog.refresh returns debug info (fixture source)', async () => {
    const c = wsClient(h.port);
    await c.waitFor((m) => m.type === 'hello');
    c.send({ type: 'catalog.refresh' }, 'cat-1');
    const ack = await c.waitFor((m) => m.type === 'ack' && m.id === 'cat-1');
    if (ack.type !== 'ack' || !ack.ok) throw new Error('bad');
    const cat = ack.result as {
      status: string;
      debug?: { source: string; entryCount: number };
    };
    expect(cat.debug?.source).toBe('fixture');
    expect(cat.debug?.entryCount).toBe(2);
    c.ws.close();
  });

  it('/api/health + /api/doctor + /api/fs', async () => {
    const health = (await fetch(`http://127.0.0.1:${h.port}/api/health`).then((r) => r.json())) as {
      ok: boolean;
      update: { current: string; latest: string; updateAvailable: boolean };
    };
    expect(health.ok).toBe(true);
    expect(health.update).toEqual({
      current: expect.any(String),
      latest: expect.any(String),
      updateAvailable: false,
      installManager: null,
    });
    const doctor = (await fetch(`http://127.0.0.1:${h.port}/api/doctor`).then((r) => r.json())) as {
      checks: unknown[];
    };
    expect(doctor.checks.length).toBeGreaterThan(3);
    const fs = (await fetch(
      `http://127.0.0.1:${h.port}/api/fs?cwd=${encodeURIComponent(process.cwd())}&q=package`,
    ).then((r) => r.json())) as { entries: { name: string }[] };
    expect(fs.entries.some((e) => e.name === 'package.json')).toBe(true);
    const denied = await fetch(`http://127.0.0.1:${h.port}/api/fs?cwd=/etc`);
    expect(denied.status).toBe(403);
  }, 40_000);
});

describe('normalizeUpdate', () => {
  it('normalizes legacy and modern plans without conflating their identities', () => {
    const entries = [{ content: 'Check result', priority: 'medium', status: 'completed' }] as const;
    expect(normalizeUpdate({ sessionUpdate: 'plan', entries: [...entries] })).toEqual([
      { type: 'plan', plan: { id: null, kind: 'items', entries } },
    ]);
    expect(
      normalizeUpdate({
        sessionUpdate: 'plan_update',
        plan: { type: 'items', planId: '1', entries: [...entries] },
      }),
    ).toEqual([{ type: 'plan', plan: { id: '1', kind: 'items', entries } }]);
    expect(
      normalizeUpdate({
        sessionUpdate: 'plan_update',
        plan: { type: 'markdown', planId: '1', content: '# Plan' },
      }),
    ).toEqual([{ type: 'plan', plan: { id: '1', kind: 'markdown', content: '# Plan' } }]);
    expect(normalizeUpdate({ sessionUpdate: 'plan_removed', planId: '1' })).toEqual([
      { type: 'planRemoved', id: '1' },
    ]);
  });

  it('preserves explicit clears on subagents and session messages', () => {
    expect(
      normalizeUpdate({
        sessionUpdate: 'subagent_update',
        sessionId: 'child',
        title: null,
        state: null,
      }),
    ).toMatchObject([{ type: 'subagent', sessionId: 'child', title: null, activity: null }]);
    expect(
      normalizeUpdate({
        sessionUpdate: 'session_message',
        messageId: 'message',
        senderSessionId: null,
        content: null,
      }),
    ).toMatchObject([
      { type: 'sessionMessage', messageId: 'message', senderSessionId: null, blocks: null },
    ]);
  });

  it('maps the real Devin update shapes', () => {
    const text = (t: string) => ({ type: 'text' as const, text: t });
    expect(
      normalizeUpdate({
        sessionUpdate: 'agent_message_chunk',
        content: text('hi'),
      } as SessionUpdate),
    ).toEqual([{ type: 'agentChunk', text: 'hi' }]);
    expect(
      normalizeUpdate({
        sessionUpdate: 'agent_thought_chunk',
        content: text('t'),
      } as SessionUpdate),
    ).toEqual([{ type: 'thoughtChunk', text: 't' }]);
    const tool = normalizeUpdate({
      sessionUpdate: 'tool_call',
      toolCallId: 'x',
      title: 'Ran ls',
      kind: 'execute',
      status: 'in_progress',
      rawInput: { command: 'ls' },
      _meta: { 'cognition.ai/cwd': '/repo', terminal_exit: { exit_code: 0 } },
    } as SessionUpdate);
    expect(tool[0]).toMatchObject({ type: 'toolCall', exitCode: 0, cwd: '/repo', command: 'ls' });
    const upd = normalizeUpdate({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'x',
      status: 'completed',
      _meta: { terminal_exit: { terminal_id: 't', exit_code: 1, signal: null } },
    } as SessionUpdate);
    expect(upd[0]).toMatchObject({ type: 'toolCallUpdate', exitCode: 1 });
    const cmds = normalizeUpdate({
      sessionUpdate: 'available_commands_update',
      availableCommands: [
        {
          name: 'plan',
          description: 'd',
          input: { hint: '[prompt]' },
          _meta: { 'cognition.ai/category': 'Session' },
        },
      ],
    } as SessionUpdate);
    expect(cmds[0]).toMatchObject({
      type: 'commands',
      commands: [{ name: 'plan', hint: '[prompt]', category: 'Session' }],
    });
    expect(
      normalizeUpdate({
        sessionUpdate: 'usage_update',
        used: 100,
        size: 1000,
        cost: { amount: 1.5, currency: 'USD' },
      } as SessionUpdate)[0],
    ).toEqual({
      type: 'usage',
      usage: { used: 100, size: 1000, cost: { amount: 1.5, currency: 'USD' } },
    });
    expect(normalizeUpdate({ sessionUpdate: 'unknown_thing' } as unknown as SessionUpdate)).toEqual(
      [],
    );
  });
});

describe('estimateCost', () => {
  it('prices by model label; Fusion/unmatched unpriced', () => {
    const catalog = {
      status: 'ready' as const,
      fetchedAt: 0,
      fromCache: false,
      entries: [
        {
          modelUid: 'x',
          label: 'SWE-2 Max',
          isNew: false,
          isBeta: false,
          prices: { input: 1, cached: 0.1, output: 4 },
        },
      ],
    };
    const stats = [
      {
        turnRequestId: 'a',
        model: 'SWE-2 Max',
        input: 1_000_000,
        cached: 1_000_000,
        output: 1_000_000,
        extra: [],
      },
      { turnRequestId: 'b', model: 'Fusion (X + Y)', input: 1, cached: 0, output: 1, extra: [] },
      { turnRequestId: 'c', model: 'Mystery', input: 1, cached: 0, output: 1, extra: [] },
    ];
    const r = estimateCost(stats, catalog);
    expect(r.amount).toBeCloseTo(1 + 0.1 + 4, 5);
    expect(r.unpriced).toBe(2);
    expect(r.estimated).toBe(true);
  });
});
