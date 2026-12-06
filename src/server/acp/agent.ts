/**
 * AgentProcess — owns the `devin acp` child and the ACP connection.
 * Spawn/capability flow ported with attribution from devin-tui
 * src/acp/connection.ts (MIT, Mark Fenner).
 */
import { type ChildProcessWithoutNullStreams, execFile, spawn } from 'node:child_process';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import {
  type AgentCapabilities,
  type AuthenticateResponse,
  type Client,
  ClientSideConnection,
  type ContentBlock,
  type CreateElicitationRequest,
  type CreateElicitationResponse,
  type InitializeResponse,
  type LoadSessionResponse,
  type NewSessionResponse,
  ndJsonStream,
  PROTOCOL_VERSION,
  type PromptResponse,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type ResumeSessionResponse,
  type SessionConfigOption,
  type SessionInfo,
  type SessionNotification,
} from '@agentclientprotocol/sdk';
import type {
  AgentInfo,
  AgentProcessModel,
  AgentStatus,
  BillingInfo,
  MentionType,
  TurnStat,
} from '../../shared/protocol.js';
import { requireNativeExecutable, resolveBin } from '../commands.js';
import { type Logger, redact, type StderrSink } from '../log.js';
import { VERSION } from '../paths.js';
import { parseBillingInfo } from './billing.js';
import { forkResult, parseSteps, previewResult, revertResult, type StepTarget } from './steps.js';

export { resolveBin, splitCommand };

/** Split a command string like `npx tsx test/fake-agent.ts` respecting quotes. */
function splitCommand(cmd: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null = re.exec(cmd);
  while (m) {
    out.push(m[1] ?? m[2] ?? m[3] ?? '');
    m = re.exec(cmd);
  }
  return out;
}

/** Can we probe auth externally? Only the real `devin` CLI exposes `auth status`. */
export function canProbeAuth(binCmd: string): boolean {
  const bin = splitCommand(binCmd)[0];
  const basename =
    process.platform === 'win32'
      ? path.win32.basename(bin ?? '').toLowerCase()
      : path.basename(bin ?? '');
  return basename === 'devin' || (process.platform === 'win32' && basename === 'devin.exe');
}

/** Probe: `devin auth status` exit 0 → logged in. Only meaningful for the real CLI. */
export function probeAuth(binCmd: string, timeoutMs = 10_000): Promise<boolean> {
  const [bin] = splitCommand(binCmd);
  if (!bin || !canProbeAuth(binCmd)) return Promise.resolve(false); // unverifiable
  const devin = resolveBin(bin);
  const args = ['auth', 'status'];
  return new Promise<boolean>((resolve) => {
    const child = execFile(
      requireNativeExecutable(devin),
      args,
      { timeout: timeoutMs, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) return resolve(false);
        const out = `${stdout}${stderr}`;
        resolve(!/not logged in|unauthenticated/i.test(out));
      },
    );
    child.on('error', () => resolve(false));
  }).catch(() => false);
}

/** Desired agent process model from config/CLI. 'auto' = daemon when supported. */
export type ProcessModelMode = 'auto' | 'daemon' | 'in-process';

/**
 * Probe: does `devin acp --help` advertise `--process-model` (CLI ≥3000.13.4)?
 * Only meaningful for the real CLI.
 */
export function probeProcessModel(binCmd: string, timeoutMs = 8_000): Promise<boolean> {
  const [bin] = splitCommand(binCmd);
  if (!bin || !canProbeAuth(binCmd)) return Promise.resolve(false);
  const devin = resolveBin(bin);
  return new Promise<boolean>((resolve) => {
    let child: ReturnType<typeof execFile>;
    try {
      child = execFile(
        requireNativeExecutable(devin),
        ['acp', '--help'],
        { timeout: timeoutMs, windowsHide: true },
        (err, stdout, stderr) => {
          if (err) return resolve(false);
          resolve(/--process-model|process_model/.test(`${stdout}${stderr}`));
        },
      );
    } catch {
      return resolve(false);
    }
    child.on('error', () => resolve(false));
  }).catch(() => false);
}

/**
 * Extra argv to pass to `devin acp` for the requested process model.
 * `supported` comes from {@link probeProcessModel}; an explicit
 * `--process-model` already in the command is left untouched upstream.
 */
export function processModelArgs(mode: ProcessModelMode, supported: boolean): string[] {
  if (!supported) return [];
  return ['--process-model', mode === 'in-process' ? 'in-process' : 'daemon'];
}

/** Read an explicit `--process-model` value out of a command's own args. */
export function explicitProcessModel(args: string[]): AgentProcessModel | undefined {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const v = a === '--process-model' ? args[i + 1] : a?.split('=')[1];
    if (a?.startsWith('--process-model') && (v === 'daemon' || v === 'in-process')) return v;
  }
  return undefined;
}

/** `_cognition.ai/turn_stats` params → TurnStat (ported from devin-tui spend.ts). */
export function parseTurnStats(params: unknown): { sessionId: string; stat: TurnStat } | null {
  if (typeof params !== 'object' || params === null) return null;
  const p = params as Record<string, unknown>;
  const sessionId = p.sessionId;
  const turnRequestId = p.turnRequestId;
  if (typeof sessionId !== 'string' || typeof turnRequestId !== 'string') return null;
  const stat: TurnStat = { turnRequestId, input: 0, cached: 0, output: 0, extra: [] };
  const CORE = new Set(['agent_messages', 'input_tokens', 'output_tokens', 'cached_input_tokens']);
  const dims = p.responseDimensions;
  if (Array.isArray(dims)) {
    for (const d of dims) {
      if (typeof d !== 'object' || d === null) continue;
      const dim = d as {
        uid?: unknown;
        label?: unknown;
        kind?: { type?: unknown; value?: unknown; tail?: unknown; pluralTail?: unknown };
      };
      if (typeof dim.uid !== 'string' || typeof dim.kind !== 'object' || !dim.kind) continue;
      const kind = dim.kind;
      if (kind.type === 'metric' && typeof kind.value === 'string') {
        if (dim.uid === 'model') stat.model = kind.value;
        continue;
      }
      if (kind.type !== 'cumulativeMetric' || typeof kind.value !== 'number') continue;
      if (dim.uid === 'input_tokens') stat.input = kind.value;
      else if (dim.uid === 'output_tokens') stat.output = kind.value;
      else if (dim.uid === 'cached_input_tokens') stat.cached = kind.value;
      else if (!CORE.has(dim.uid)) {
        stat.extra.push({
          uid: dim.uid,
          label: typeof dim.label === 'string' ? dim.label : dim.uid,
          value: kind.value,
          tail: typeof kind.tail === 'string' ? kind.tail : '',
          pluralTail:
            typeof kind.pluralTail === 'string'
              ? kind.pluralTail
              : typeof kind.tail === 'string'
                ? kind.tail
                : '',
        });
      }
    }
  }
  return { sessionId, stat };
}

export interface AgentEvents {
  onStatus: (status: AgentStatus) => void;
  onSessionNotification: (n: SessionNotification) => void;
  onTurnStats: (sessionId: string, stat: TurnStat) => void;
  onBillingInfo: (info: BillingInfo) => void;
  /** requestId → resolve with the response; caller owns PermissionRequest lifecycle */
  onPermissionRequest: (
    sessionId: string,
    req: RequestPermissionRequest,
  ) => Promise<RequestPermissionResponse>;
  /** `elicitation/create` — the agent asks the user for structured input */
  onElicitation: (req: CreateElicitationRequest) => Promise<CreateElicitationResponse>;
  onSessionsReopened: () => void;
  /** live permission request resolvers keyed by requestId (set by sessions.ts) */
}

export class AgentProcess {
  status: AgentStatus = { phase: 'starting' };
  /** latest `_cognition.ai/billingInformation` push, if any */
  billingInfo?: BillingInfo;
  private child?: ChildProcessWithoutNullStreams;
  private conn?: ClientSideConnection;
  private init?: InitializeResponse;
  private restartAttempt = 0;
  private restartTimer?: NodeJS.Timeout;
  private spawnedAt = 0;
  private disposed = false;
  private generation = 0;
  private stoppingChild?: Promise<void>;
  private reopenedGeneration?: number;
  private openSessions = new Set<{ sessionId: string; cwd: string }>();
  private prepared = false;
  /** extra argv appended at spawn (`--process-model …`) — set by prepare() */
  private spawnArgs: string[] = [];
  /** resolved process model of the spawned `devin acp` child */
  processModel?: AgentProcessModel;

  constructor(
    private opts: {
      command: string;
      cwd: string;
      log: Logger;
      stderrLog: StderrSink;
      processModel?: ProcessModelMode;
    },
    private ev: AgentEvents,
  ) {}

  get running(): boolean {
    return !!this.child && this.child.exitCode === null && !this.child.killed;
  }

  get agentInfo(): AgentInfo | undefined {
    const caps = this.init?.agentCapabilities as AgentCapabilities | undefined;
    if (!this.init) return undefined;
    const meta = (caps?._meta ?? {}) as Record<string, unknown>;
    const mentions = meta['cognition.ai/mentionTypes'];
    return {
      name: this.init.agentInfo?.name ?? undefined,
      title: this.init.agentInfo?.title ?? undefined,
      version: this.init.agentInfo?.version ?? undefined,
      processModel: this.processModel,
      caps: {
        loadSession: caps?.loadSession === true,
        resumeSession: caps?.sessionCapabilities?.resume != null,
        listSessions: caps?.sessionCapabilities?.list != null,
        deleteSessions: caps?.sessionCapabilities?.delete != null,
        image: caps?.promptCapabilities?.image === true,
        embeddedContext: caps?.promptCapabilities?.embeddedContext === true,
        rename: meta['cognition.ai/sessionRename'] === true || meta['cognition.ai/rename'] === true,
        editableCommands: meta['cognition.ai/editableCommands'] === true,
        closeSession: caps?.sessionCapabilities?.close != null,
        forceClose:
          (caps?.sessionCapabilities?.close?._meta as Record<string, unknown> | undefined)?.[
            'cognition.ai/force'
          ] === true,
        midTurnPrompts: meta['cognition.ai/midTurnPrompts'] === true,
        chains: meta['cognition.ai/chains'] === true,
        stepPicker: meta['cognition.ai/revert'] === true,
        contentSearch: meta['cognition.ai/sessionListContentSearch'] === true,
        sortDirection: meta['cognition.ai/sessionListSortDirection'] === true,
        multiRoot:
          meta['cognition.ai/multiRootWorkspace'] === true ||
          caps?.sessionCapabilities?.additionalDirectories != null,
        mentionTypes: Array.isArray(mentions) ? (mentions as MentionType[]) : [],
        meta,
      },
    };
  }

  get authMethods() {
    return (this.init?.authMethods ?? []).map((m) => ({
      id: m.id,
      name: m.name,
      description: m.description,
    }));
  }

  private statusSubs = new Set<(s: AgentStatus) => void>();

  /** Extra status subscribers (SessionManager listens without owning onStatus). */
  onStatus(fn: (s: AgentStatus) => void): () => void {
    this.statusSubs.add(fn);
    return () => this.statusSubs.delete(fn);
  }

  private setStatus(s: AgentStatus): void {
    this.status = s;
    this.ev.onStatus(s);
    for (const fn of this.statusSubs) fn(s);
  }

  /** Track sessions to re-open after a restart. */
  trackOpen(sessionId: string, cwd: string): void {
    this.openSessions.add({ sessionId, cwd });
  }
  untrack(sessionId: string): void {
    for (const s of this.openSessions) if (s.sessionId === sessionId) this.openSessions.delete(s);
  }

  /**
   * One-time feature detection before the first spawn: resolves the process
   * model for the real `devin` CLI (shared daemon since 3000.13.4 — sessions
   * survive client restarts and attach from several clients at once).
   */
  async prepare(): Promise<void> {
    if (this.prepared) return;
    this.prepared = true;
    const [rawBin, ...args] = splitCommand(this.opts.command);
    const explicit = explicitProcessModel(args);
    if (explicit) {
      this.processModel = explicit;
      return;
    }
    if (!rawBin || !canProbeAuth(this.opts.command) || !args.includes('acp')) return;
    const supported = await probeProcessModel(this.opts.command);
    if (!supported) {
      this.opts.log.info('devin acp has no --process-model (CLI <3000.13.4) — in-process');
      return;
    }
    const mode = this.opts.processModel ?? 'auto';
    this.spawnArgs = processModelArgs(mode, true);
    this.processModel = mode === 'in-process' ? 'in-process' : 'daemon';
    this.opts.log.info(`devin acp process model: ${this.processModel}`);
  }

  spawn(): void {
    if (this.disposed || this.child || this.stoppingChild) return;
    const [rawBin, ...baseArgs] = splitCommand(this.opts.command);
    if (!rawBin) throw new Error('empty agent command');
    const bin = resolveBin(rawBin);
    const args = [...baseArgs, ...this.spawnArgs];
    const generation = ++this.generation;
    this.opts.log.info(`spawn: ${bin} ${args.join(' ')} (cwd=${this.opts.cwd})`);
    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(requireNativeExecutable(bin), args, {
        cwd: this.opts.cwd,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: process.env,
        windowsHide: true,
      });
    } catch (e) {
      this.setStatus({ phase: 'error', message: (e as Error).message, code: 'spawn_failed' });
      return;
    }
    this.child = child;
    this.spawnedAt = Date.now();
    child.stderr.on('data', (d: Buffer) => this.opts.stderrLog.write(d));
    child.on('error', (err) => {
      if (generation !== this.generation) return;
      this.opts.log.error(`agent spawn error: ${err.message}`);
      this.detach();
      this.setStatus({ phase: 'error', message: err.message, code: 'spawn_failed' });
    });
    child.on('exit', (code, signal) => {
      this.connectionLost(generation, `exit code ${code} signal ${signal}`);
    });
    const stream = ndJsonStream(
      Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
      Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
    );
    const conn = new ClientSideConnection(() => this.clientHandler(generation), stream);
    this.conn = conn;
    void conn.closed.then(() => this.connectionLost(generation, 'ACP connection closed'));
    void this.handshake(conn, generation);
  }

  private clientHandler(generation: number): Client {
    return {
      sessionUpdate: (n) => {
        if (generation === this.generation) this.ev.onSessionNotification(n);
      },
      requestPermission: (req) =>
        generation === this.generation
          ? this.ev.onPermissionRequest(req.sessionId, req)
          : ({ outcome: { outcome: 'cancelled' } } satisfies RequestPermissionResponse),
      createElicitation: (req) =>
        generation === this.generation ? this.ev.onElicitation(req) : { action: 'cancel' },
      completeElicitation: () => Promise.resolve(),
      extNotification: (method, params) => {
        if (generation !== this.generation) return;
        if (method === '_cognition.ai/turn_stats') {
          const ts = parseTurnStats(params);
          if (ts) this.ev.onTurnStats(ts.sessionId, ts.stat);
        } else if (method === '_cognition.ai/billingInformation') {
          const info = parseBillingInfo(params);
          if (info) {
            this.billingInfo = info;
            this.ev.onBillingInfo(info);
          }
          // full params → log: the payload shape is undocumented, keep it discoverable
          this.opts.log.info(`billingInformation ${JSON.stringify(redact(params)).slice(0, 4000)}`);
        } else {
          const p = params as { channel?: string; message?: string; level?: string };
          if (method === '_cognition.ai/output') {
            this.opts.stderrLog.write(
              `[ext output${p.level ? `/${p.level}` : ''}${p.channel ? ` ${p.channel}` : ''}] ${p.message ?? ''}\n`,
            );
          } else {
            this.opts.log.info(`ext ${method} ${JSON.stringify(params).slice(0, 400)}`);
          }
        }
      },
    };
  }

  private async handshake(conn: ClientSideConnection, generation: number): Promise<void> {
    try {
      const init = await conn.initialize({
        protocolVersion: PROTOCOL_VERSION,
        clientCapabilities: {
          fs: { readTextFile: false, writeTextFile: false },
          terminal: false,
          subagents: {},
          plan: {},
          // form elicitation: ask_user_question reaches us as elicitation/create
          elicitation: { form: {} },
          // Cognition extension features this client uses; the agent parses
          // them into its "client capabilities" summary (verified in its log).
          _meta: {
            'cognition.ai/midTurnPrompts': true, // steering: prompt during a turn
            'cognition.ai/queuedMessages': true,
            'cognition.ai/chains': true, // side-chains; required for /btw
            'cognition.ai/revert': true,
          },
        },
        clientInfo: { name: 'devin-pocket', title: 'Devin Pocket', version: VERSION },
      });
      if (generation !== this.generation || conn.signal.aborted) return;
      this.init = init;
      this.restartAttempt = 0;
      const methods = this.authMethods;
      const authed =
        methods.length === 0 ||
        (canProbeAuth(this.opts.command) && (await probeAuth(this.opts.command)));
      if (generation !== this.generation || conn.signal.aborted) return;
      if (authed) this.markReady(generation);
      else this.setStatus({ phase: 'needsAuth', methods });
    } catch (e) {
      if (generation !== this.generation || conn.signal.aborted) return;
      this.opts.log.error(`handshake failed: ${(e as Error).message}`);
      this.setStatus({ phase: 'error', message: (e as Error).message, code: 'acp_protocol' });
    }
  }

  private markReady(generation: number): void {
    this.setStatus({ phase: 'ready' });
    if (
      generation === this.generation &&
      this.openSessions.size &&
      this.reopenedGeneration !== generation
    ) {
      this.reopenedGeneration = generation;
      this.ev.onSessionsReopened();
    }
  }

  private connectionLost(generation: number, reason: string): void {
    if (generation !== this.generation || this.disposed) return;
    this.opts.log.info(`agent disconnected: ${reason}`);
    const restartGeneration = this.detach();
    const uptime = Date.now() - this.spawnedAt;
    if (uptime > 60_000) this.restartAttempt = 0;
    const delay = Math.min(1000 * 2 ** this.restartAttempt, 30_000);
    this.restartAttempt++;
    this.setStatus({
      phase: 'restarting',
      attempt: this.restartAttempt,
      inMs: delay,
      reason,
    });
    this.restartTimer = setTimeout(() => {
      this.restartTimer = undefined;
      void this.spawnAfterStop(restartGeneration);
    }, delay);
  }

  async authenticate(methodId: string): Promise<AuthenticateResponse | undefined> {
    const conn = this.conn;
    if (!conn) return undefined;
    const generation = this.generation;
    this.setStatus({ phase: 'authenticating', methodId });
    try {
      const res = await conn.authenticate({ methodId });
      // Trust a successful authenticate for agents we cannot probe externally.
      const authed = canProbeAuth(this.opts.command) ? await probeAuth(this.opts.command) : true;
      if (generation !== this.generation || conn.signal.aborted) return undefined;
      if (authed) this.markReady(generation);
      else this.setStatus({ phase: 'needsAuth', methods: this.authMethods });
      return res;
    } catch (e) {
      if (generation === this.generation && !conn.signal.aborted) {
        this.setStatus({
          phase: 'needsAuth',
          methods: this.authMethods,
          error: (e as Error).message,
        });
      }
      throw e;
    }
  }

  async logout(): Promise<void> {
    const conn = this.conn;
    await conn?.logout({}).catch(() => {});
    if (conn === this.conn && !conn?.signal.aborted) {
      this.setStatus({ phase: 'needsAuth', methods: this.authMethods });
    }
  }

  markNeedsAuth(message?: string): void {
    this.setStatus({ phase: 'needsAuth', methods: this.authMethods, error: message });
  }

  private get c(): ClientSideConnection {
    if (!this.conn) throw new Error('agent not connected');
    return this.conn;
  }

  // ---- session RPCs (thin wrappers; error surfaces to caller) --------------

  async newSession(cwd: string): Promise<NewSessionResponse> {
    return this.c.newSession({ cwd, mcpServers: [] });
  }

  async loadSession(sessionId: string, cwd: string): Promise<LoadSessionResponse> {
    return this.c.loadSession({ cwd, mcpServers: [], sessionId });
  }

  async resumeSession(sessionId: string, cwd: string): Promise<ResumeSessionResponse> {
    return this.c.resumeSession({ sessionId, cwd, mcpServers: [] });
  }

  async listSteps(sessionId: string) {
    return parseSteps(
      await this.c.extMethod('_cognition.ai/revert/listSteps', { sessionId }),
      this.init?.agentCapabilities?._meta?.['cognition.ai/revertByUserMessageId'] === true,
    );
  }

  async forkStep(sessionId: string, target: StepTarget): Promise<string> {
    const res = await this.c.extMethod('_cognition.ai/revert/forkFromStep', {
      sessionId,
      ...target,
    });
    return forkResult.parse(res).forkedSessionId;
  }

  async previewRevert(sessionId: string, target: StepTarget) {
    const res = await this.c.extMethod('_cognition.ai/revert/preview', { sessionId, ...target });
    return previewResult.parse(res);
  }

  async revertStep(sessionId: string, target: StepTarget) {
    const res = await this.c.extMethod('_cognition.ai/revert/execute', { sessionId, ...target });
    return revertResult.safeParse(res);
  }

  async listSessions(cwd?: string, content?: string): Promise<SessionInfo[]> {
    const meta: Record<string, unknown> = {};
    if (content) meta['cognition.ai/content'] = content;
    // newest-first server-side ordering — verified on CLI ≥3000.14 (sort caps)
    const capsMeta = (this.init?.agentCapabilities?._meta ?? {}) as Record<string, unknown>;
    const orderBy = capsMeta['cognition.ai/sessionListOrderBy'];
    if (Array.isArray(orderBy) && orderBy.includes('updated_at')) {
      meta['cognition.ai/orderBy'] = 'updated_at';
    }
    if (capsMeta['cognition.ai/sessionListSortDirection'] === true) {
      meta['cognition.ai/sortDirection'] = 'desc';
    }
    const res = await this.c.listSessions({
      ...(cwd ? { cwd } : {}),
      ...(Object.keys(meta).length ? { _meta: meta } : {}),
    });
    return res.sessions;
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.c.deleteSession({ sessionId });
  }

  /** session/close — `force` releases locks held by other processes. */
  async closeSession(sessionId: string, force = false): Promise<void> {
    await this.c.closeSession({
      sessionId,
      ...(force ? { _meta: { 'cognition.ai/force': true } } : {}),
    });
  }

  async prompt(
    sessionId: string,
    blocks: ContentBlock[],
    meta?: Record<string, unknown>,
  ): Promise<PromptResponse> {
    return this.c.prompt({ sessionId, prompt: blocks, ...(meta ? { _meta: meta } : {}) });
  }

  async cancel(sessionId: string): Promise<void> {
    await this.c.cancel({ sessionId });
  }

  async setMode(sessionId: string, modeId: string): Promise<void> {
    await this.c.setSessionMode({ sessionId, modeId });
  }

  async setConfigOption(
    sessionId: string,
    configId: string,
    value: string,
  ): Promise<SessionConfigOption[] | undefined> {
    const res = await this.c.setSessionConfigOption({ sessionId, configId, value });
    return res.configOptions;
  }

  restart(): void {
    this.disposed = false;
    const generation = this.detach();
    this.setStatus({ phase: 'starting' });
    void this.spawnAfterStop(generation);
  }

  dispose(): void {
    this.disposed = true;
    this.detach();
  }

  private async spawnAfterStop(generation: number): Promise<void> {
    await this.stoppingChild;
    if (generation !== this.generation || this.disposed) return;
    this.stoppingChild = undefined;
    this.spawn();
  }

  private detach(): number {
    const generation = ++this.generation;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = undefined;
    const child = this.child;
    this.child = undefined;
    this.conn = undefined;
    this.init = undefined;
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      this.stoppingChild = new Promise<void>((resolve) => {
        const timeout = setTimeout(() => child.kill('SIGKILL'), 1500).unref();
        child.once('exit', () => {
          clearTimeout(timeout);
          resolve();
        });
        child.kill('SIGTERM');
      });
    }
    return generation;
  }
}
