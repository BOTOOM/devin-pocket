import fs from 'node:fs';
import path from 'node:path';
import type {
  ContentBlock,
  CreateElicitationRequest,
  CreateElicitationResponse,
  PermissionOption,
  RequestPermissionRequest,
  SessionNotification,
} from '@agentclientprotocol/sdk';
import type {
  ContentBlock as CB,
  ElicitationRequest,
  ElicitationResponse,
  PermissionRequest,
  QueuedPrompt,
  RevertPreview,
  ServerMessage,
  SessionEvent,
  SessionState,
  SessionSummary,
  ToolCallContent,
  ToolCallLocation,
  TurnStat,
  Workspace,
} from '../shared/protocol.js';
import { applyEvent, initialSessionState } from '../shared/reducer.js';
import type { AgentProcess } from './acp/agent.js';
import { normalizeUpdate, userMessageIdOf } from './acp/normalize.js';
import type { StepTarget } from './acp/steps.js';
import type { Logger } from './log.js';
import { sanitizeMachineEvent } from './machine-events.js';
import { titlesFile } from './paths.js';
import { validateCwd } from './workspace.js';

type Send = (msg: ServerMessage) => void;
type AttachMode = 'open' | 'reconnect' | 'rewind';
const EVENT_LOG_LIMIT = 500;

interface PendingPermission {
  sessionId: string;
  resolve: (resp: {
    outcome: { outcome: 'cancelled' } | { outcome: 'selected'; optionId: string };
  }) => void;
}

interface PendingElicitation {
  sessionId: string;
  resolve: (resp: CreateElicitationResponse) => void;
}

/** Map ACP errors to friendlier messages — session_locked carries structured data. */
export function translateLockError(e: unknown, sessionId: string): Error {
  const err = e as { message?: string; data?: Record<string, unknown> };
  if (err?.data?.['cognition.ai/errorKind'] !== 'session_locked') {
    return e instanceof Error ? e : new Error(String(e));
  }
  const pid = err.data['cognition.ai/lockHolderPid'];
  const suffix =
    typeof pid === 'number'
      ? `otro proceso (PID ${pid}) / another process (PID ${pid})`
      : 'otro proceso / another process';
  return new Error(
    `La sesión '${sessionId}' está abierta en ${suffix} — ciérrala allí o usa "Forzar cierre" / close it there or use force close`,
  );
}

/** Local title overrides when the agent can't rename (see rename()). */
function loadTitles(): Record<string, string> {
  try {
    return JSON.parse(fs.readFileSync(titlesFile(), 'utf8')) as Record<string, string>;
  } catch {
    return {};
  }
}

function saveTitle(sessionId: string, title: string): void {
  try {
    const t = loadTitles();
    t[sessionId] = title;
    const f = titlesFile();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify(t));
  } catch {
    // best-effort
  }
}

export class SessionManager {
  private sessions = new Map<string, SessionState>();
  private eventLog = new Map<string, { seq: number; event: SessionEvent; at: number }[]>();
  private seqFloor = new Map<string, number>();
  private subagentParents = new Map<string, string>();
  private listeners = new Set<Send>();
  private permissions = new Map<string, PendingPermission>();
  private elicitations = new Map<string, PendingElicitation>();
  private permSeq = 0;
  /** sessionId → prompt text whose user_message_chunk echo should be swallowed */
  private echoExpect = new Map<
    string,
    {
      id?: string;
      text: string;
      buf: string;
      userMessageId?: string;
    }
  >();
  private lastList: SessionSummary[] = [];
  private active = new Set<string>();
  private interrupting = new Set<string>();
  private sideActive = new Set<string>();
  private hydrated = new Set<string>();
  private attached = new Set<string>();
  private needsReplay = new Set<string>();
  private loadStats = new Map<
    string,
    {
      updates: number;
      events: number;
      pipelineMs: number;
      staged?: SessionState;
      addedSubagents: Set<string>;
    }
  >();
  private closing = new Map<string, Promise<void>>();
  /** sessionId → in-flight open() so concurrent requests share one replay */
  private opening = new Map<string, Promise<SessionState>>();
  private stepMutations = new Set<string>();
  private preparingInitialMode = new Set<string>();
  private revertPreviews = new Map<
    string,
    { id: string; seq: number; target: StepTarget; expiresAt: number }
  >();

  constructor(
    private agent: AgentProcess,
    private workspaces: Workspace[],
    private log: Logger,
  ) {
    agent.onStatus((s) => {
      if (s.phase === 'ready') {
        // populate the session list at startup and after (re)authentication
        void this.list().catch((e) => this.log.warn(`session/list: ${(e as Error).message}`));
        // never auto-send queued prompts after an agent error — re-render the
        // queue so the UI shows its send-now action
        for (const sess of this.sessions.values()) {
          if (sess.queue.length > 0) {
            this.emitEvent(sess.sessionId, { type: 'queueChanged', queue: [...sess.queue] });
          }
        }
      } else if (s.phase === 'restarting' || s.phase === 'error' || s.phase === 'starting') {
        for (const id of this.hydrated) {
          if (
            s.phase === 'restarting' ||
            this.agent.processModel === 'daemon' ||
            this.active.has(id) ||
            this.sideActive.has(id)
          ) {
            this.needsReplay.add(id);
          }
        }
        // the ACP connection is gone — pending permission RPCs would hang forever
        this.attached.clear();
        this.cancelPendingRequests(() => true);
        this.subagentParents.clear();
        this.revertPreviews.clear();
      }
    });
  }

  validateWorkspaceCwd(cwd: string): string {
    return validateCwd(cwd, this.workspaces);
  }

  private cancelPendingRequests(matches: (sessionId: string) => boolean): void {
    for (const [id, p] of this.permissions) {
      if (matches(p.sessionId)) this.respondPermission(id, { kind: 'cancelled' });
    }
    for (const [id, p] of this.elicitations) {
      if (matches(p.sessionId)) this.respondElicitation(id, { action: 'cancel' });
    }
  }

  onEvent(fn: Send): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(msg: ServerMessage): void {
    for (const fn of this.listeners) fn(msg);
  }

  private emitEvent(sessionId: string, ev: SessionEvent): void {
    const { root, path } = this.sessionRoute(sessionId);
    const s = this.sessions.get(root);
    if (!s) return;
    const event: SessionEvent = path.length ? { type: 'childEvent', path, event: ev } : ev;
    const next = applyEvent(s, event);
    this.sessions.set(root, next);
    const log = this.eventLog.get(root) ?? [];
    log.push({ seq: next.seq, event: sanitizeMachineEvent(event), at: Date.now() });
    if (log.length > EVENT_LOG_LIMIT) log.splice(0, log.length - EVENT_LOG_LIMIT);
    this.eventLog.set(root, log);
    // During a session/load replay thousands of updates would each become a WS
    // message; clients only need the `loading` flag and the final snapshot.
    if (!s.loading || ev.type === 'loading') {
      this.emit({ type: 'session.event', sessionId: root, seq: next.seq, event });
    }
  }

  private ensure(sessionId: string, cwd?: string): SessionState {
    let s = this.sessions.get(sessionId);
    if (!s) {
      s = {
        ...initialSessionState(sessionId, cwd ?? process.cwd()),
        seq: this.seqFloor.get(sessionId) ?? 0,
      };
      this.sessions.set(sessionId, s);
    }
    return s;
  }

  isSubagent(sessionId: string): boolean {
    return this.subagentParents.has(sessionId);
  }

  private sessionRoute(sessionId: string): { root: string; path: string[] } {
    const path: string[] = [];
    let root = sessionId;
    for (
      let parent = this.subagentParents.get(root);
      parent;
      parent = this.subagentParents.get(root)
    ) {
      path.unshift(root);
      root = parent;
    }
    return { root, path };
  }

  private restoreSubagentRoutes(state: SessionState, addedSubagents: Set<string>): void {
    for (const item of state.items) {
      if (item.kind !== 'subagent') continue;
      const owner = this.subagentParents.get(item.child.sessionId);
      if (owner && owner !== state.sessionId) continue;
      this.subagentParents.set(item.child.sessionId, state.sessionId);
      if (!owner) addedSubagents.add(item.child.sessionId);
      this.restoreSubagentRoutes(item.child, addedSubagents);
    }
  }

  /** Feed an ACP notification into the matching session state. */
  handleNotification(n: SessionNotification): void {
    const sid = n.sessionId;
    const { root, path } = this.sessionRoute(sid);
    if (!this.sessions.has(root)) return;
    const stat = this.loadStats.get(root);
    if (stat) stat.updates++;
    const channel = n.update._meta?.['cognition.ai/channel'] ?? n._meta?.['cognition.ai/channel'];
    const instant = n.update._meta?.['cognition.ai/instant'] === true;
    const isAside =
      !stat?.staged &&
      this.sideActive.has(sid) &&
      (channel === 'btw' || instant || !this.active.has(sid));
    if (
      isAside &&
      n.update.sessionUpdate === 'agent_message_chunk' &&
      n.update.content.type === 'text'
    ) {
      this.emitEvent(sid, { type: 'asideChunk', text: n.update.content.text });
      return;
    }
    if (
      !stat?.staged &&
      n.update.sessionUpdate === 'user_message_chunk' &&
      this.sideActive.has(sid)
    ) {
      const block = n.update.content;
      if (channel === 'btw' || (block.type === 'text' && block.text.startsWith('/btw '))) return;
    }
    if (!stat?.staged && n.update.sessionUpdate === 'user_message_chunk') {
      // swallow the live echo of a prompt we already rendered locally
      const block = n.update.content;
      const text = block.type === 'text' ? block.text : '';
      const ex = this.echoExpect.get(sid);
      if (ex) {
        const acc = ex.buf + text;
        if (ex.text.startsWith(acc)) {
          ex.buf = acc;
          const userMessageId = userMessageIdOf(n.update);
          if (userMessageId) {
            if (ex.userMessageId && ex.userMessageId !== userMessageId) ex.id = undefined;
            ex.userMessageId = userMessageId;
          }
          if (acc === ex.text) {
            if (ex.id && ex.userMessageId) {
              this.emitEvent(sid, {
                type: 'userMessageIdentified',
                id: ex.id,
                userMessageId: ex.userMessageId,
              });
            }
            this.echoExpect.delete(sid);
          }
          return;
        }
        this.echoExpect.delete(sid);
      }
    }
    const events = normalizeUpdate(n.update);
    const t0 = stat ? performance.now() : 0;
    for (const ev of events) {
      if (ev.type === 'subagent') {
        const owner = this.subagentParents.get(ev.sessionId);
        if (ev.sessionId === root || path.includes(ev.sessionId) || (owner && owner !== sid))
          continue;
        this.subagentParents.set(ev.sessionId, sid);
        if (!owner) stat?.addedSubagents.add(ev.sessionId);
      }
      if (stat?.staged) {
        stat.staged = applyEvent(
          stat.staged,
          path.length ? { type: 'childEvent', path, event: ev } : ev,
        );
        continue;
      }
      this.emitEvent(sid, ev);
      if (
        ev.type === 'subagent' &&
        ev.activity?.state === 'idle' &&
        ev.activity.stopReason === 'cancelled'
      ) {
        this.cancelPendingRequests((sessionId) => sessionId === ev.sessionId);
      }
    }
    if (stat) {
      stat.events += events.length;
      stat.pipelineMs += performance.now() - t0;
    }
    // session_info_update can carry a generated title (bare /rename) — keep the
    // session list in sync so Home shows it without a manual refresh.
    const info = events.find((e) => e.type === 'info');
    if (!stat?.staged && !path.length && info?.type === 'info' && info.title)
      this.syncTitle(sid, info.title);
  }

  private syncTitle(sessionId: string, title: string): void {
    const t = title.trim();
    if (!t || !this.lastList.some((s) => s.sessionId === sessionId && s.title !== t)) return;
    this.lastList = this.lastList.map((s) => (s.sessionId === sessionId ? { ...s, title: t } : s));
    this.emit({ type: 'sessions.list', sessions: this.summaries() });
  }

  handleTurnStats(sessionId: string, stat: TurnStat): void {
    const load = this.loadStats.get(sessionId);
    if (load?.staged) {
      load.staged = applyEvent(load.staged, { type: 'turnStats', stat });
      return;
    }
    if (!this.sessions.has(sessionId)) return;
    this.emitEvent(sessionId, { type: 'turnStats', stat });
  }

  openStates(): SessionState[] {
    return [...this.sessions.values()];
  }

  eventsSince(sessionId: string, afterSeq: number, limit: number) {
    const state = this.sessions.get(sessionId);
    if (!state) return undefined;
    const log = this.eventLog.get(sessionId) ?? [];
    const events = log.filter((entry) => entry.seq > afterSeq).slice(0, limit);
    const oldestSeq = log[0]?.seq;
    return {
      events,
      latestSeq: state.seq,
      oldestSeq,
      truncated: oldestSeq !== undefined && afterSeq < oldestSeq - 1,
    };
  }

  summaries(): SessionSummary[] {
    return this.lastList
      .filter((s) => !this.isSubagent(s.sessionId))
      .map((s) => ({ ...s, open: this.sessions.has(s.sessionId) }));
  }

  /** session/list globally, then per configured workspace (+ cwd when different). */
  async list(cwd?: string, query?: string, broadcast = true): Promise<SessionSummary[]> {
    const cwds = new Set<string>();
    for (const w of this.workspaces) cwds.add(w.path);
    if (cwd) cwds.add(cwd);
    if (cwds.size === 0) cwds.add(process.cwd());
    const titles = loadTitles();
    const out: SessionSummary[] = [];
    const seen = new Set<string>();
    const pushInfos = (infos: Awaited<ReturnType<AgentProcess['listSessions']>>, c?: string) => {
      for (const si of infos) {
        if (seen.has(si.sessionId) || this.isSubagent(si.sessionId)) continue;
        seen.add(si.sessionId);
        const meta = si._meta ?? {};
        const locked =
          meta['cognition.ai/isLocked'] === true || meta['cognition.ai/isLocked'] === 'true';
        const pid = meta['cognition.ai/lockHolderPid'];
        const hum = meta['cognition.ai/hasUserMessages'];
        const planPath = meta['cognition.ai/planFilePath'];
        out.push({
          sessionId: si.sessionId,
          cwd: si.cwd ?? c ?? process.cwd(),
          title: titles[si.sessionId] ?? si.title ?? undefined,
          updatedAt: si.updatedAt ?? undefined,
          locked,
          lockHolderPid: typeof pid === 'number' ? pid : null,
          hasUserMessages: typeof hum === 'boolean' ? hum : undefined,
          planFilePath: typeof planPath === 'string' ? planPath : undefined,
          open: this.sessions.has(si.sessionId),
        });
      }
    };
    // ACP allows omitting cwd — one global query first, then per-cwd merge.
    // `query` searches session content (`cognition.ai/content`), global only.
    const q = query?.trim() || undefined;
    // content search only exists on agents that declare it; others ignore the
    // meta and would return everything — fall back to a local title filter.
    const agentSearch = this.agent.agentInfo?.caps.contentSearch === true;
    try {
      pushInfos(await this.agent.listSessions(undefined, agentSearch ? q : undefined));
    } catch (e) {
      this.log.debug(`session/list (no cwd): ${(e as Error).message}`);
    }
    for (const c of q && agentSearch ? [] : cwds) {
      try {
        pushInfos(await this.agent.listSessions(c), c);
      } catch (e) {
        this.log.warn(`session/list ${c}: ${(e as Error).message}`);
        if (/not logged in|not authenticated|auth/i.test((e as Error).message)) {
          this.agent.markNeedsAuth((e as Error).message);
          throw e;
        }
      }
    }
    // sessions we just created may not be in the agent's list yet — merge them in
    const qLower = q?.toLowerCase();
    for (const s of this.sessions.values()) {
      if (!seen.has(s.sessionId) && (!qLower || (s.title ?? '').toLowerCase().includes(qLower))) {
        seen.add(s.sessionId);
        out.push({
          sessionId: s.sessionId,
          cwd: s.cwd,
          title: s.title,
          locked: false,
          lockHolderPid: null,
          open: true,
        });
      }
    }
    // newest first; agent-side searches must not replace the unfiltered inventory cache
    out.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
    const filtered =
      qLower && !agentSearch
        ? out.filter((s) => (s.title ?? s.sessionId).toLowerCase().includes(qLower))
        : out;
    if (!qLower) this.lastList = out;
    if (broadcast) this.emit({ type: 'sessions.list', sessions: filtered });
    return filtered;
  }

  async create(cwd: string, options: { prepareMode?: boolean } = {}): Promise<SessionState> {
    cwd = validateCwd(cwd, this.workspaces);
    const res = await this.agent.newSession(cwd);
    const _s = this.ensure(res.sessionId, cwd);
    this.hydrated.add(res.sessionId);
    this.attached.add(res.sessionId);
    this.agent.trackOpen(res.sessionId, cwd);
    if (options.prepareMode) {
      this.preparingInitialMode.add(res.sessionId);
      this.emitEvent(res.sessionId, { type: 'loading', loading: true });
    }
    if (res.modes) {
      this.emitEvent(res.sessionId, {
        type: 'modes',
        modes: res.modes.availableModes.map((m) => ({
          id: m.id,
          name: m.name,
          description: m.description,
        })),
        currentMode: res.modes.currentModeId,
      });
    }
    if (res.configOptions) {
      this.emitEvent(res.sessionId, { type: 'configOptions', options: res.configOptions });
    }
    this.emit({ type: 'session.snapshot', state: this.sessions.get(res.sessionId)! });
    void this.list(cwd).catch((e) => this.log.warn(`session/list: ${(e as Error).message}`));
    return this.sessions.get(res.sessionId)!;
  }

  /** Create a session and validate it before applying the mode and again before unlocking it. */
  async createWithMode(
    cwd: string,
    modeId: string,
    validate?: (state: SessionState) => void,
  ): Promise<SessionState> {
    const created = await this.create(cwd, { prepareMode: true });
    try {
      validate?.(created);
      if (created.currentMode !== modeId) await this.setModeInternal(created.sessionId, modeId);
      const applied = this.sessions.get(created.sessionId);
      if (!applied) throw new Error('session closed while applying the initial mode');
      validate?.(applied);
      this.emitEvent(created.sessionId, { type: 'loading', loading: false });
      const finished = this.sessions.get(created.sessionId);
      if (!finished) throw new Error('session closed while applying the initial mode');
      this.emit({ type: 'session.snapshot', state: finished });
      return finished;
    } finally {
      this.preparingInitialMode.delete(created.sessionId);
    }
  }

  private assertNotPreparingInitialMode(sessionId: string): void {
    if (this.preparingInitialMode.has(sessionId)) {
      throw new Error('initial session mode is being applied');
    }
  }

  open(sessionId: string, cwd: string): Promise<SessionState> {
    return this.attach(sessionId, cwd, 'open');
  }

  private attach(sessionId: string, cwd: string, mode: AttachMode): Promise<SessionState> {
    if (mode !== 'rewind' && this.stepMutations.has(sessionId))
      throw new Error('session step operation in progress');
    // Clients can send duplicate session.open (effect re-runs, reconnects);
    // a second loadSession would replay the whole history into the same state.
    const pending = this.opening.get(sessionId);
    if (pending) return pending;
    const p = this.doOpen(sessionId, cwd, mode);
    this.opening.set(sessionId, p);
    const clear = () => this.opening.delete(sessionId);
    p.then(clear, clear);
    return p;
  }

  private async doOpen(sessionId: string, cwd: string, mode: AttachMode): Promise<SessionState> {
    // a just-closed session may still have its session/close RPC in flight —
    // wait for it so it can't release the lock we're about to take.
    await this.closing.get(sessionId);
    const state = this.ensure(sessionId, cwd);
    const continuedAfterClose = this.seqFloor.has(sessionId);
    const warm = this.hydrated.has(sessionId);
    const caps = this.agent.agentInfo?.caps;
    const needsReplay = this.needsReplay.has(sessionId) || mode !== 'reconnect';
    // Resume doesn't replay history. Refresh after a gap whenever load is available.
    const resume =
      mode !== 'rewind' &&
      warm &&
      caps?.resumeSession === true &&
      (!needsReplay || !caps.loadSession);
    const replayBase =
      mode === 'rewind' ? { ...initialSessionState(sessionId, cwd), title: state.title } : state;
    if (!warm) this.emitEvent(sessionId, { type: 'loading', loading: true });
    const stat = {
      updates: 0,
      events: 0,
      pipelineMs: 0,
      staged:
        warm && !resume ? applyEvent(replayBase, { type: 'loading', loading: true }) : undefined,
      addedSubagents: new Set<string>(),
    };
    this.loadStats.set(sessionId, stat);
    const t0 = performance.now();
    let opened = false;
    try {
      if (resume) this.restoreSubagentRoutes(state, stat.addedSubagents);
      const res = await (resume
        ? this.agent.resumeSession(sessionId, cwd)
        : this.agent.loadSession(sessionId, cwd)
      ).catch((e) => {
        throw translateLockError(e, sessionId);
      });
      opened = true;
      const current = this.sessions.get(sessionId);
      if (!current) throw new Error('session closed during attach');
      let attached = current;
      if (stat.staged) {
        const replay = applyEvent(stat.staged, { type: 'loading', loading: false });
        attached = {
          ...current,
          items: replay.items,
          plans: replay.plans,
          turnStats: replay.turnStats,
          commands: replay.commands,
          configOptions: replay.configOptions,
          currentMode: replay.currentMode,
          title: replay.title,
          usage: replay.usage,
          seq: current.seq + 1,
        };
      }
      if (res.modes) {
        attached = applyEvent(attached, {
          type: 'modes',
          modes: res.modes.availableModes.map((m) => ({
            id: m.id,
            name: m.name,
            description: m.description,
          })),
          currentMode: res.modes.currentModeId,
        });
      }
      if (res.configOptions) {
        attached = applyEvent(attached, { type: 'configOptions', options: res.configOptions });
      }
      this.sessions.set(sessionId, attached);
      if (stat.staged && mode !== 'rewind') {
        this.emitEvent(sessionId, { type: 'transcriptReset', reason: 'reload' });
      }
      if (mode === 'rewind') {
        this.eventLog.delete(sessionId);
        this.emitEvent(sessionId, { type: 'transcriptReset', reason: 'revert' });
      }
      stat.addedSubagents.clear();
      this.agent.trackOpen(sessionId, cwd);
      this.hydrated.add(sessionId);
      this.attached.add(sessionId);
      if (!resume) this.needsReplay.delete(sessionId);
      if (stat.staged && attached.title) this.syncTitle(sessionId, attached.title);
    } finally {
      this.loadStats.delete(sessionId);
      if (resume && stat.addedSubagents.size) {
        this.cancelPendingRequests((id) => stat.addedSubagents.has(id));
      }
      for (const id of stat.addedSubagents) this.subagentParents.delete(id);
      if (!resume) {
        this.log.info(
          `session/load ${sessionId}: ${stat.updates} updates, ${stat.events} events, ` +
            `pipeline ${Math.round(stat.pipelineMs)}ms, total ${Math.round(performance.now() - t0)}ms`,
        );
      }
      if (!warm) {
        if (!opened) {
          this.sessions.delete(sessionId);
          this.eventLog.delete(sessionId);
          this.emit({ type: 'session.closed', sessionId });
        } else {
          this.emitEvent(sessionId, { type: 'loading', loading: false });
          const current = this.sessions.get(sessionId);
          if (current) this.emit({ type: 'session.snapshot', state: current });
        }
      }
    }
    if (!warm && continuedAfterClose && opened) {
      this.emitEvent(sessionId, { type: 'transcriptReset', reason: 'reload' });
    }
    const attached = this.sessions.get(sessionId)!;
    if (warm) this.emit({ type: 'session.snapshot', state: attached });
    return attached;
  }

  close(sessionId: string): void {
    if (this.stepMutations.has(sessionId)) throw new Error('session step operation in progress');
    this.revertPreviews.delete(sessionId);
    // resolve pending permission requests so the agent's turn can unwind
    this.cancelPendingRequests((id) => this.sessionRoute(id).root === sessionId);
    const current = this.sessions.get(sessionId);
    if (current) this.seqFloor.set(sessionId, current.seq);
    this.sessions.delete(sessionId);
    this.eventLog.delete(sessionId);
    this.hydrated.delete(sessionId);
    this.attached.delete(sessionId);
    this.needsReplay.delete(sessionId);
    this.echoExpect.delete(sessionId);
    this.sideActive.delete(sessionId);
    this.agent.untrack(sessionId);
    // release the agent-side lock so other clients can open it. Tracked in
    // `closing` so a fast reopen waits for it instead of racing session/load.
    if (this.agent.agentInfo?.caps.closeSession) {
      const p = this.agent
        .closeSession(sessionId)
        .catch((e) => this.log.debug(`session/close ${sessionId}: ${(e as Error).message}`))
        .finally(() => this.closing.delete(sessionId));
      this.closing.set(sessionId, p);
    }
    this.emit({ type: 'session.closed', sessionId });
  }

  /** Force-close a session held by another process (`cognition.ai/force`),
   *  e.g. a stale lock left by a crashed client. */
  async forceClose(sessionId: string): Promise<void> {
    if (this.stepMutations.has(sessionId)) throw new Error('session step operation in progress');
    if (!this.agent.agentInfo?.caps.forceClose) {
      throw new Error('agent does not support forced session/close');
    }
    await this.agent.closeSession(sessionId, true);
    void this.list().catch((e) => this.log.warn(`session/list: ${(e as Error).message}`));
  }

  canDeleteSessions(): boolean {
    return !!this.agent.agentInfo?.caps.deleteSessions;
  }

  async delete(sessionId: string): Promise<void> {
    if (this.stepMutations.has(sessionId)) throw new Error('session step operation in progress');
    await this.agent.deleteSession(sessionId);
    this.close(sessionId);
    void this.list().catch((e) => this.log.warn(`session/list: ${(e as Error).message}`));
  }

  /** Prefer the agent's own `/rename` slash command; fall back to a local
   *  title override persisted in <state>/titles.json (agent can't rename).
   *  An empty title asks the agent to generate one (CLI ≥3000.11.205). */
  async rename(sessionId: string, title: string): Promise<void> {
    const s = this.sessions.get(sessionId);
    const hasRenameCmd = s?.commands.some((c) => c.name === 'rename');
    if (hasRenameCmd && s) {
      await this.prompt(sessionId, [
        { type: 'text', text: title ? `/rename ${title}` : '/rename' },
      ]);
      if (!title) return; // agent generates + announces via session_info_update
    } else {
      if (!title) throw new Error('auto-rename requires an open session');
      saveTitle(sessionId, title);
    }
    // update session state + the cached list so clients see the title at once
    this.emitEvent(sessionId, { type: 'info', title });
    this.lastList = this.lastList.map((x) => (x.sessionId === sessionId ? { ...x, title } : x));
    this.emit({ type: 'sessions.list', sessions: this.summaries() });
  }

  askAside(sessionId: string, question: string): void {
    this.assertNotPreparingInitialMode(sessionId);
    const s = this.sessions.get(sessionId);
    const q = question.trim();
    if (!s || s.loading || this.stepMutations.has(sessionId))
      throw new Error('session is not open');
    // /btw runs on a side chain; the real agent doesn't list it in
    // availableCommands but accepts it when we declared chains support.
    const chains = this.agent.agentInfo?.caps.chains === true;
    if (!s.commands.some((c) => c.name === 'btw') && !chains) {
      throw new Error('/btw is not available');
    }
    if (!q || q.length > 4000) throw new Error('invalid question');
    if (this.sideActive.has(sessionId)) throw new Error('side question already running');
    if (!this.canDispatch(sessionId)) throw new Error('session is not attached to the agent');
    this.sideActive.add(sessionId);
    this.emitEvent(sessionId, { type: 'asideStarted', question: q });
    void this.agent
      .prompt(sessionId, [{ type: 'text', text: `/btw ${q}` }], {
        'cognition.ai/chain': 'btw',
      })
      .then(() => {
        this.sideActive.delete(sessionId);
        this.emitEvent(sessionId, { type: 'asideEnded' });
      })
      .catch((e) => {
        this.sideActive.delete(sessionId);
        this.emitEvent(sessionId, { type: 'asideEnded', error: (e as Error).message });
      });
  }

  enqueue(sessionId: string, blocks: CB[]): string {
    this.assertNotPreparingInitialMode(sessionId);
    const s = this.sessions.get(sessionId);
    if (!s || s.loading || this.stepMutations.has(sessionId))
      throw new Error('session is not open');
    if (blocks.length === 0) throw new Error('empty prompt');
    if (s.queue.length >= 10) throw new Error('queue is full');
    const shouldStart = s.queue.length === 0;
    const item: QueuedPrompt = { id: crypto.randomUUID(), blocks };
    this.emitEvent(sessionId, { type: 'queueChanged', queue: [...s.queue, item] });
    if (shouldStart) this.startNext(sessionId);
    return item.id;
  }

  /** Queue-jump a direct prompt without starting older queued prompts first. */
  async enqueueNow(sessionId: string, blocks: CB[]): Promise<string> {
    this.assertNotPreparingInitialMode(sessionId);
    const s = this.sessions.get(sessionId);
    if (!s || s.loading || this.stepMutations.has(sessionId))
      throw new Error('session is not open');
    if (blocks.length === 0) throw new Error('empty prompt');
    const item: QueuedPrompt = { id: crypto.randomUUID(), blocks };
    this.emitEvent(sessionId, { type: 'queueChanged', queue: [item, ...s.queue] });
    try {
      await this.sendNow(sessionId, item.id);
    } catch (error) {
      this.removeQueued(sessionId, item.id);
      throw error;
    }
    return item.id;
  }

  removeQueued(sessionId: string, id: string): boolean {
    const s = this.sessions.get(sessionId);
    if (!s?.queue.some((p) => p.id === id)) return false;
    this.emitEvent(sessionId, { type: 'queueChanged', queue: s.queue.filter((p) => p.id !== id) });
    return true;
  }

  /** Replace a queued prompt's blocks in place, keeping its position. */
  updateQueued(sessionId: string, id: string, blocks: CB[]): boolean {
    const s = this.sessions.get(sessionId);
    const idx = s?.queue.findIndex((p) => p.id === id) ?? -1;
    if (!s || idx < 0 || blocks.length === 0) return false;
    const queue = [...s.queue];
    queue[idx] = { id, blocks };
    this.emitEvent(sessionId, { type: 'queueChanged', queue });
    return true;
  }

  async sendNow(sessionId: string, id: string): Promise<void> {
    this.assertNotPreparingInitialMode(sessionId);
    if (this.stepMutations.has(sessionId)) throw new Error('session step operation in progress');
    const s = this.sessions.get(sessionId);
    const item = s?.queue.find((p) => p.id === id);
    if (!s || !item) throw new Error('queued message not found');
    if (!this.canDispatch(sessionId)) throw new Error('session is not attached to the agent');
    // Steering (CLI ≥3000.11.92): a mid-turn prompt joins the running turn —
    // no cancel, no lost progress. Fall back to cancel+resend on old agents.
    if (this.active.has(sessionId) && this.agent.agentInfo?.caps.midTurnPrompts) {
      this.emitEvent(sessionId, {
        type: 'queueChanged',
        queue: s.queue.filter((p) => p.id !== id),
      });
      // The steer RPC resolves only when the merged turn ends — return without
      // holding the command ack for the whole turn; a failure emits a session
      // 'error' event plus a toast (state.error is not rendered) and puts the
      // item back at the head of the queue.
      void this.steer(sessionId, item.blocks).catch((e) => {
        this.emit({
          type: 'toast',
          level: 'error',
          key: 'toast.sendFailed',
          text: (e as Error).message,
        });
        const rest = this.sessions.get(sessionId)?.queue ?? [];
        this.emitEvent(sessionId, { type: 'queueChanged', queue: [item, ...rest] });
      });
      return;
    }
    this.emitEvent(sessionId, {
      type: 'queueChanged',
      queue: [item, ...s.queue.filter((p) => p.id !== id)],
    });
    if (this.active.has(sessionId)) {
      if (this.interrupting.has(sessionId)) return;
      this.interrupting.add(sessionId);
      try {
        await this.cancel(sessionId);
      } catch (error) {
        this.interrupting.delete(sessionId);
        throw error;
      }
      // Dispatch is already decided; wait in the background however long the
      // cancelled turn needs, then start the item still at the queue head.
      void this.finishInterruption(sessionId);
    } else this.startNext(sessionId);
  }

  private async finishInterruption(sessionId: string): Promise<void> {
    try {
      while (this.active.has(sessionId)) await new Promise((r) => setTimeout(r, 50));
    } finally {
      this.interrupting.delete(sessionId);
      this.startNext(sessionId);
    }
  }

  private canDispatch(sessionId: string): boolean {
    return (
      this.agent.status.phase === 'ready' &&
      this.attached.has(sessionId) &&
      !this.opening.has(sessionId)
    );
  }

  private startNext(sessionId: string): void {
    const s = this.sessions.get(sessionId);
    if (
      !s ||
      !this.canDispatch(sessionId) ||
      this.active.has(sessionId) ||
      this.interrupting.has(sessionId) ||
      this.stepMutations.has(sessionId)
    )
      return;
    const [next, ...rest] = s.queue;
    if (!next) return;
    this.emitEvent(sessionId, { type: 'queueChanged', queue: rest });
    void this.prompt(sessionId, next.blocks).catch((e) => {
      this.log.warn(`queued prompt: ${(e as Error).message}`);
    });
  }

  /** Inject a message into the running turn (steering). Renders the user echo
   *  locally like prompt() but does not take `active` or flip the turn phase —
   *  the owning turn emits turnEnded when the merged turn finishes. */
  private async steer(sessionId: string, blocks: CB[]): Promise<void> {
    const s = this.sessions.get(sessionId);
    if (!s || s.loading) throw new Error('session is not open');
    try {
      await this.promptWithEcho(sessionId, blocks, 'steer');
    } catch (e) {
      this.emitEvent(sessionId, { type: 'error', message: (e as Error).message });
      throw e;
    } finally {
      this.echoExpect.delete(sessionId);
    }
  }

  private async promptWithEcho(
    sessionId: string,
    blocks: CB[],
    mode: 'prompt' | 'steer' = 'prompt',
  ) {
    const id = crypto.randomUUID();
    const text = blocks.map((b) => (b.type === 'text' ? b.text : '')).join('');
    if (mode === 'steer') {
      const pending = this.echoExpect.get(sessionId);
      if (pending) pending.id = undefined;
    }
    const echo = { id: mode === 'prompt' ? id : undefined, text, buf: '' };
    if (text) this.echoExpect.set(sessionId, echo);
    this.emitEvent(sessionId, { type: 'userPrompt', id, blocks });
    const response = await this.agent.prompt(sessionId, blocks as ContentBlock[]);
    const userMessageId = userMessageIdOf(response);
    if (userMessageId) {
      this.emitEvent(sessionId, { type: 'userMessageIdentified', id, userMessageId });
    }
    return response;
  }

  async prompt(sessionId: string, blocks: CB[]): Promise<{ stopReason: string }> {
    this.assertNotPreparingInitialMode(sessionId);
    const state = this.sessions.get(sessionId);
    if (!state || state.loading || this.active.has(sessionId) || this.stepMutations.has(sessionId))
      throw new Error('session is not open or already working');
    if (!this.canDispatch(sessionId)) throw new Error('session is not attached to the agent');
    this.active.add(sessionId);
    this.emitEvent(sessionId, { type: 'turnStarted' });
    let success = false;
    let stopReason: string | undefined;
    try {
      const res = await this.promptWithEcho(sessionId, blocks);
      success = true;
      stopReason = res.stopReason;
      this.emitEvent(sessionId, { type: 'turnEnded', stopReason: res.stopReason });
      return { stopReason: res.stopReason };
    } catch (e) {
      const msg = (e as Error).message;
      if (/not logged in|not authenticated|unauthoriz|auth/i.test(msg)) {
        this.agent.markNeedsAuth(msg);
      }
      this.emitEvent(sessionId, { type: 'error', message: msg });
      this.emitEvent(sessionId, { type: 'turnEnded', stopReason: 'error' });
      throw e;
    } finally {
      this.echoExpect.delete(sessionId);
      this.active.delete(sessionId);
      // a cancelled turn (Stop) must not drain the queue — the user resumes
      // via "Enviar ahora"
      if (success && stopReason !== 'cancelled') this.startNext(sessionId);
    }
  }

  async cancel(sessionId: string): Promise<void> {
    await this.agent.cancel(sessionId);
    this.cancelPendingRequests((id) => this.sessionRoute(id).root === sessionId);
  }

  private stepSession(sessionId: string): SessionState {
    this.assertNotPreparingInitialMode(sessionId);
    if (!this.agent.agentInfo?.caps.stepPicker) throw new Error('step picker is not supported');
    const state = this.sessions.get(sessionId);
    if (
      !state ||
      state.loading ||
      !this.canDispatch(sessionId) ||
      this.active.has(sessionId) ||
      this.sideActive.has(sessionId) ||
      this.interrupting.has(sessionId) ||
      this.stepMutations.has(sessionId)
    ) {
      throw new Error('session is not idle and open');
    }
    return state;
  }

  async listSteps(sessionId: string) {
    this.stepSession(sessionId);
    return (await this.agent.listSteps(sessionId)).map((s) => s.display);
  }

  async forkStep(sessionId: string, stepId: string): Promise<{ sessionId: string }> {
    const { cwd } = this.stepSession(sessionId);
    this.stepMutations.add(sessionId);
    try {
      const step = (await this.agent.listSteps(sessionId)).find((s) => s.display.id === stepId);
      if (!step?.forkTarget) throw new Error('step is no longer available to fork');
      const forkId = await this.agent.forkStep(sessionId, step.forkTarget);
      await this.open(forkId, cwd);
      void this.list(cwd).catch((e) => this.log.warn(`session/list: ${(e as Error).message}`));
      return { sessionId: forkId };
    } finally {
      this.stepMutations.delete(sessionId);
    }
  }

  async previewRevert(sessionId: string, stepId: string): Promise<RevertPreview> {
    const { seq } = this.stepSession(sessionId);
    const step = (await this.agent.listSteps(sessionId)).find((s) => s.display.id === stepId);
    if (!step?.revertTarget) throw new Error('step is no longer available to revert');
    const result = await this.agent.previewRevert(sessionId, step.revertTarget);
    if (this.stepSession(sessionId).seq !== seq) throw new Error('session changed; preview again');
    const previewId = crypto.randomUUID();
    this.revertPreviews.delete(sessionId);
    if (!result.conflicts.length) {
      this.revertPreviews.set(sessionId, {
        id: previewId,
        seq,
        target: step.revertTarget,
        expiresAt: Date.now() + 5 * 60_000,
      });
    }
    return {
      previewId,
      fileActions: result.fileActions.map(({ path, kind }) => ({ path, type: kind.type })),
      warnings: result.irreversibleWarnings.map((w) => w.description),
      conflicts: result.conflicts.map((c) => c.description),
    };
  }

  async revertStep(sessionId: string, previewId: string): Promise<{ issues: string[] }> {
    const { cwd, seq } = this.stepSession(sessionId);
    const preview = this.revertPreviews.get(sessionId);
    if (
      !preview ||
      preview.id !== previewId ||
      preview.seq !== seq ||
      preview.expiresAt < Date.now()
    )
      throw new Error('revert preview is missing or expired; preview again');
    this.revertPreviews.delete(sessionId);
    this.stepMutations.add(sessionId);
    try {
      const result = await this.agent.revertStep(sessionId, preview.target);
      this.needsReplay.add(sessionId);
      this.attached.delete(sessionId);
      await this.attach(sessionId, cwd, 'rewind');
      if (!result.success) throw new Error('reverted session; could not read file undo outcomes');
      return {
        issues: result.data.outcomes
          .filter((outcome) => outcome.status !== 'success')
          .map(
            (outcome) => `${outcome.path}: ${outcome.error ?? outcome.reason ?? outcome.status}`,
          ),
      };
    } finally {
      this.stepMutations.delete(sessionId);
    }
  }

  private async setModeInternal(sessionId: string, modeId: string): Promise<void> {
    await this.agent.setMode(sessionId, modeId);
    this.emitEvent(sessionId, { type: 'mode', modeId });
  }

  async setMode(sessionId: string, modeId: string): Promise<void> {
    this.assertNotPreparingInitialMode(sessionId);
    await this.setModeInternal(sessionId, modeId);
  }

  async setConfigOption(sessionId: string, configId: string, value: string): Promise<void> {
    this.assertNotPreparingInitialMode(sessionId);
    const opts = await this.agent.setConfigOption(sessionId, configId, value);
    if (opts) this.emitEvent(sessionId, { type: 'configOptions', options: opts });
  }

  /** Called by AgentProcess requestPermission handler. */
  requestPermission(
    sessionId: string,
    req: RequestPermissionRequest,
  ): Promise<{ outcome: { outcome: 'cancelled' } | { outcome: 'selected'; optionId: string } }> {
    if (this.isSubagent(sessionId) && !this.sessions.has(this.sessionRoute(sessionId).root)) {
      return Promise.resolve({ outcome: { outcome: 'cancelled' } });
    }
    const requestId = `perm-${++this.permSeq}`;
    const meta = req.toolCall._meta as Record<string, unknown> | undefined;
    const editable = meta?.['cognition.ai/editableCommand'];
    const rule = meta?.['cognition.ai/permissionRule'];
    const reason = meta?.['cognition.ai/permissionReason'];
    const request: PermissionRequest = {
      requestId,
      toolCallId: req.toolCall.toolCallId,
      title: req.toolCall.title ?? '',
      toolKind: (req.toolCall.kind as string | undefined) ?? 'other',
      options: req.options as PermissionOption[],
      editableCommand: typeof editable === 'string' ? editable : undefined,
      permissionRule: typeof rule === 'string' ? rule : undefined,
      permissionReason: typeof reason === 'string' ? reason : undefined,
      content: req.toolCall.content as ToolCallContent[] | undefined,
      locations: req.toolCall.locations as ToolCallLocation[] | undefined,
      rawInput: req.toolCall.rawInput,
      at: Date.now(),
    };
    return new Promise((resolve) => {
      this.permissions.set(requestId, { sessionId, resolve });
      this.emitEvent(sessionId, { type: 'permissionRequested', request });
    });
  }

  respondPermission(
    requestId: string,
    outcome: { kind: 'selected'; optionId: string; editedCommand?: string } | { kind: 'cancelled' },
  ): boolean {
    const p = this.permissions.get(requestId);
    if (!p) return false;
    this.permissions.delete(requestId);
    if (outcome.kind === 'cancelled') {
      p.resolve({ outcome: { outcome: 'cancelled' } });
    } else {
      p.resolve({ outcome: { outcome: 'selected', optionId: outcome.optionId } });
    }
    this.emitEvent(p.sessionId, { type: 'permissionResolved', requestId });
    return true;
  }

  /**
   * Called by AgentProcess createElicitation handler (`elicitation/create`).
   * Only session-scoped form requests reach the UI; url/custom modes and
   * request-scoped elicitations are declined so the agent can fall back.
   */
  requestElicitation(req: CreateElicitationRequest): Promise<CreateElicitationResponse> {
    const sessionId =
      'sessionId' in req && typeof req.sessionId === 'string' ? req.sessionId : undefined;
    if (
      req.mode !== 'form' ||
      !sessionId ||
      !this.sessions.has(this.sessionRoute(sessionId).root)
    ) {
      this.log.info(
        `elicitation/create mode=${req.mode} session=${sessionId ?? 'request-scoped'} — declined`,
      );
      return Promise.resolve({ action: 'cancel' });
    }
    const requestId = `elic-${++this.permSeq}`;
    const request: ElicitationRequest = {
      requestId,
      sessionId,
      message: req.message,
      schema: req.requestedSchema as ElicitationRequest['schema'],
      toolCallId:
        'toolCallId' in req && typeof req.toolCallId === 'string' ? req.toolCallId : undefined,
      at: Date.now(),
    };
    return new Promise((resolve) => {
      this.elicitations.set(requestId, { sessionId, resolve });
      this.emitEvent(sessionId, { type: 'elicitationRequested', request });
    });
  }

  respondElicitation(requestId: string, response: ElicitationResponse): boolean {
    const p = this.elicitations.get(requestId);
    if (!p) return false;
    this.elicitations.delete(requestId);
    p.resolve(
      response.action === 'accept'
        ? { action: 'accept', content: response.content ?? null }
        : { action: response.action },
    );
    this.emitEvent(p.sessionId, { type: 'elicitationResolved', requestId });
    return true;
  }

  /** Re-open sessions after an agent restart, re-broadcasting snapshots. */
  async reopenAll(): Promise<void> {
    const tracked = this.openStates();
    for (const s of tracked) {
      if (this.agent.status.phase !== 'ready') return;
      if (!this.sessions.has(s.sessionId)) continue;
      try {
        await this.attach(s.sessionId, s.cwd, 'reconnect');
      } catch (e) {
        this.log.warn(`reopen failed ${s.sessionId}: ${(e as Error).message}`);
      }
    }
  }
}
