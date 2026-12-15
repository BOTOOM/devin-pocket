#!/usr/bin/env node
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { AgentStatus, BillingInfo } from '../shared/protocol.js';
import { AgentProcess } from './acp/agent.js';
import { type Args, parseArgs, serializeArgs } from './args.js';
import {
  adminRequest,
  createAgent,
  listAgents,
  listDevices,
  pairing,
  printPairing,
  runningServerUrl,
} from './auth-cli.js';
import { getCatalog, loadCatalog } from './catalog.js';
import { doctorReport } from './doctor.js';
import { PocketServer } from './http.js';
import { Logger, readLogs, StderrSink } from './log.js';
import { isLoopback } from './network.js';
import {
  type Config,
  ensureDirs,
  isTermux,
  loadConfig,
  pidFile,
  stateDir,
  VERSION,
} from './paths.js';
import { openUrlCommand, stopDaemon } from './platform.js';
import { SessionManager } from './sessions.js';
import { savedStartArgs } from './startup.js';
import { installPackage, runningPackageDir, runUpdate, startUpdateChecks } from './update.js';

function box(lines: string[]): void {
  const w = Math.max(...lines.map((l) => l.length)) + 4;
  const bar = '─'.repeat(w);
  process.stdout.write(`\n╭${bar}╮\n`);
  for (const l of lines) process.stdout.write(`│  ${l.padEnd(w - 2)}│\n`);
  process.stdout.write(`╰${bar}╯\n\n`);
}

function openBrowser(url: string): void {
  const [command, args] = openUrlCommand(process.platform, url, isTermux());
  spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true })
    .on('error', () => {})
    .unref();
}

function wakeLock(): void {
  if (!isTermux()) return;
  try {
    spawn('termux-wake-lock', [], { stdio: 'ignore', detached: true })
      .on('error', () => {})
      .unref();
  } catch {
    // termux-api missing — fine
  }
}

function readPid(): number | null {
  try {
    const pid = Number(fs.readFileSync(pidFile(), 'utf8').trim());
    if (!Number.isSafeInteger(pid) || pid <= 0) return null;
    process.kill(pid, 0);
    return pid;
  } catch {
    return null;
  }
}

/** Spawn the detached supervisor (this process exits; supervisor owns the pidfile). */
function daemonize(args: Args): number {
  ensureDirs();
  recordStartArgs(args);
  const logFile = path.join(stateDir(), 'daemon.out.log');
  const out = fs.openSync(logFile, 'a');
  const env: NodeJS.ProcessEnv = { ...process.env, DEVIN_POCKET_SUPERVISOR: '1' };
  delete env.DEVIN_POCKET_DAEMON;
  // re-serialize as `start ...` so `restart` doesn't daemonize itself forever
  const argv = [process.argv[1] ?? '', ...serializeArgs(args)];
  const child = spawn(process.execPath, argv, {
    detached: true,
    windowsHide: true,
    stdio: ['ignore', out, out],
    env,
  });
  child.unref();
  fs.writeFileSync(pidFile(), String(child.pid));
  return child.pid ?? 0;
}

function recordStartArgs(args: Args): void {
  fs.writeFileSync(
    path.join(stateDir(), 'start-args.json'),
    JSON.stringify(savedStartArgs(args, fileConfig)),
    { mode: 0o600 },
  );
}

/**
 * Supervisor loop (DEVIN_POCKET_SUPERVISOR=1): spawns the real server as a
 * child with --foreground, respawns on crash with 1s→30s backoff (reset after
 * 60s uptime), gives up after 10 consecutive fast failures.
 */
async function supervise(): Promise<void> {
  ensureDirs();
  const logFile = path.join(stateDir(), 'daemon.out.log');
  const out = fs.openSync(logFile, 'a');
  const supArgs = parseArgs(process.argv.slice(2));
  const argv = [process.argv[1] ?? '', ...serializeArgs(supArgs), '--foreground'];
  const env: NodeJS.ProcessEnv = { ...process.env, DEVIN_POCKET_DAEMON: '1' };
  delete env.DEVIN_POCKET_SUPERVISOR;

  wakeLock();
  let failures = 0;
  let backoff = 1000;
  let quitting = false;
  let child: ReturnType<typeof spawn> | null = null;

  process.on('SIGTERM', () => {
    quitting = true;
    child?.kill('SIGTERM');
  });
  process.on('SIGINT', () => {
    quitting = true;
    child?.kill('SIGTERM');
  });

  while (!quitting) {
    const startedAt = Date.now();
    const code = await new Promise<number>((resolve) => {
      child = spawn(process.execPath, argv, {
        stdio: ['ignore', out, out],
        env,
        windowsHide: true,
      });
      child.on('error', () => resolve(127));
      child.on('exit', (c) => resolve(c ?? 1));
    });
    if (quitting) break;
    if (code === 0) break; // clean shutdown
    const uptime = Date.now() - startedAt;
    if (uptime > 60_000) {
      failures = 0;
      backoff = 1000;
    } else {
      failures += 1;
      backoff = Math.min(backoff * 2, 30_000);
    }
    if (failures >= 10) {
      fs.writeSync(out, `devin-pocket: giving up after ${failures} fast crashes\n`);
      break;
    }
    fs.writeSync(out, `devin-pocket: child exited (${code}), restart in ${backoff}ms\n`);
    await new Promise((r) => setTimeout(r, backoff));
  }
  try {
    fs.unlinkSync(pidFile());
  } catch {
    // ignore
  }
}

interface ServerHandle {
  server: PocketServer;
  agent: AgentProcess;
}

async function runServer(args: Args): Promise<ServerHandle> {
  ensureDirs();
  const { config } = loadConfig();
  const merged: Config = {
    ...config,
    port,
    host,
    agentCommand: args.agent ?? process.env.DEVIN_POCKET_AGENT ?? config.agentCommand,
    agentProcessModel: args.processModel ?? config.agentProcessModel,
  };
  const log = new Logger();
  startUpdateChecks(log);
  const stderr = new StderrSink();

  // agent.status listeners: SessionManager + (once up) the WS broadcast
  const statusListeners = new Set<(s: AgentStatus) => void>();
  // billing push listeners — WS broadcast attaches once the server is up
  const billingListeners = new Set<(b: BillingInfo) => void>();
  // created after agent — SessionManager takes the agent in its ctor
  let sessions!: SessionManager;
  const agent = new AgentProcess(
    {
      command: merged.agentCommand,
      cwd: args.cwd ?? process.cwd(),
      log,
      stderrLog: stderr,
      processModel: merged.agentProcessModel,
    },
    {
      onStatus: (s) => {
        for (const l of statusListeners) l(s);
      },
      onSessionNotification: (n) => sessions.handleNotification(n),
      onTurnStats: (sid, st) => sessions.handleTurnStats(sid, st),
      onBillingInfo: (b) => {
        for (const l of billingListeners) l(b);
      },
      onPermissionRequest: (sid, req) => sessions.requestPermission(sid, req),
      onElicitation: (req) => sessions.requestElicitation(req),
      onSessionsReopened: () => void sessions.reopenAll(),
    },
  );
  sessions = new SessionManager(agent, merged.workspaces, log);

  const server = new PocketServer({
    agent,
    sessions,
    log,
    config: merged,
    dev: args.dev,
    authRequired: !isLoopback(merged.host),
    agentCwd: args.cwd ?? process.cwd(),
  });
  statusListeners.add((s) =>
    server.broadcast({ type: 'agent.status', status: s, info: agent.agentInfo }),
  );
  billingListeners.add((b) => server.broadcast({ type: 'billing', billing: b }));
  try {
    await server.start();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EADDRINUSE') {
      log.error(`port ${merged.port} in use`);
      process.stderr.write(`Puerto en uso / Port in use: ${merged.port} — usa / use --port\n`);
      process.exit(2);
    }
    throw e;
  }
  fs.writeFileSync(
    path.join(stateDir(), 'server.json'),
    JSON.stringify({ host: merged.host, port: server.port }),
    { mode: 0o600 },
  );
  void loadCatalog(false, log).then((c) => server.broadcast({ type: 'catalog', catalog: c }));
  // refresh pricing once a day
  setInterval(
    () =>
      void loadCatalog(true, log).then((c) => server.broadcast({ type: 'catalog', catalog: c })),
    24 * 3600 * 1000,
  ).unref();
  // re-fetch pricing once the agent is usable — covers login completing
  // (models list needs auth) and transient CLI failures at startup;
  // loadCatalog(false) joins the initial load while it is still in flight.
  let prevPhase: AgentStatus['phase'] = 'starting';
  statusListeners.add((s) => {
    if (s.phase === 'ready' && prevPhase !== 'ready' && getCatalog().status !== 'ready') {
      void loadCatalog(false, log).then((c) => server.broadcast({ type: 'catalog', catalog: c }));
    }
    prevPhase = s.phase;
  });
  if (!isLoopback(merged.host)) {
    log.info(
      `listening on ${merged.host} — protegido por emparejamiento / protected by pairing (no TLS)`,
    );
  }
  await agent.prepare();
  agent.spawn();

  const shutdown = (): void => {
    log.info('shutting down');
    agent.dispose();
    void server.stop().then(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  return { server, agent };
}

const args = parseArgs(process.argv.slice(2));
const { config: fileConfig } = loadConfig();
const port = args.port ?? fileConfig.port;
const host = args.host ?? fileConfig.host;

async function showPairing(open = false, waitForServer = false): Promise<void> {
  const until = Date.now() + (waitForServer ? 15000 : 0);
  while (true) {
    try {
      const grant = await pairing(args);
      if (grant) {
        printPairing(grant, args.qr === 'ascii');
        if (open) {
          const browserGrant = await pairing(args);
          if (browserGrant?.urls[0]) openBrowser(browserGrant.urls[0]);
        }
      } else if (open) openBrowser(runningServerUrl(args).href);
      return;
    } catch (error) {
      if (Date.now() < until) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        continue;
      }
      process.stderr.write(
        `No se pudo conectar al servidor / Could not contact the running server: ${(error as Error).message}\n`,
      );
      process.exitCode = 1;
      return;
    }
  }
}

switch (args.cmd) {
  case 'pair': {
    await showPairing();
    break;
  }
  case 'devices': {
    try {
      if (args.revoke) {
        await adminRequest(
          args.revoke === 'all'
            ? '/api/auth/devices'
            : `/api/auth/devices/${encodeURIComponent(args.revoke)}`,
          'DELETE',
          args,
        );
        process.stdout.write('Dispositivos revocados / Devices revoked\n');
      } else await listDevices(args);
    } catch (error) {
      process.stderr.write(
        `No se pudo contactar al servidor / Could not contact the running server: ${(error as Error).message}\n`,
      );
      process.exitCode = 1;
    }
    break;
  }
  case 'agents': {
    try {
      const action = args.agentAction ?? 'list';
      if (action === 'create') await createAgent(args);
      else if (action === 'revoke') {
        if (!args.agentId) throw new Error('revoke requiere un id / revoke requires an id');
        await adminRequest(`/api/auth/agents/${encodeURIComponent(args.agentId)}`, 'DELETE', args);
        process.stdout.write('Agente revocado / Agent revoked\n');
      } else await listAgents(args);
    } catch (error) {
      process.stderr.write(
        `No se pudo gestionar agentes / Could not manage agents: ${(error as Error).message}\n`,
      );
      process.exitCode = 1;
    }
    break;
  }
  case 'update': {
    const packageDir = runningPackageDir();
    let startArgs = ['start'];
    process.exitCode = await runUpdate(args, {
      packageDir,
      stop: async () => {
        const pid = readPid();
        if (!pid) return false;
        try {
          const recorded: unknown = JSON.parse(
            fs.readFileSync(path.join(stateDir(), 'start-args.json'), 'utf8'),
          );
          if (
            Array.isArray(recorded) &&
            recorded[0] === 'start' &&
            recorded.every((v) => typeof v === 'string')
          )
            startArgs = recorded;
        } catch {}
        process.kill(pid, 'SIGTERM');
        const until = Date.now() + 8000;
        while (Date.now() < until) {
          try {
            process.kill(pid, 0);
          } catch {
            return true;
          }
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        throw new Error('Server did not stop; no packages were changed.');
      },
      restart: async (installed) => {
        const original = parseArgs(startArgs);
        if (original.foreground || original.dev) {
          process.stdout.write(
            `Pocket was running in foreground/dev mode. Restart it manually with its original command: devin-pocket ${startArgs.join(' ')}\n`,
          );
          return;
        }
        const code = installed
          ? await installPackage('devin-pocket', startArgs)
          : await installPackage(process.execPath, [process.argv[1] ?? '', ...startArgs]);
        if (code !== 0)
          throw new Error('Could not restart Pocket. Run devin-pocket start manually.');
      },
    });
    break;
  }
  case 'start': {
    if (process.env.DEVIN_POCKET_SUPERVISOR === '1') {
      fs.writeFileSync(pidFile(), String(process.pid));
      await supervise();
    } else if (args.foreground || args.dev || process.env.DEVIN_POCKET_DAEMON === '1') {
      const url = `http://${host}:${port}`;
      box(
        [
          `devin-pocket v${VERSION}`,
          `Abre en el navegador / Open in browser:`,
          url,
          isTermux() ? 'Termux detectado — wake lock on' : '',
          isLoopback(host)
            ? ''
            : 'Protegida por emparejamiento / Protected by pairing — sin TLS / no TLS',
        ].filter(Boolean),
      );
      const supervised = process.env.DEVIN_POCKET_DAEMON === '1';
      if (!supervised) wakeLock();
      await runServer(args);
      if (!supervised) {
        recordStartArgs(args);
        fs.writeFileSync(pidFile(), String(process.pid));
        if (!isLoopback(host)) await showPairing(args.open);
        else if (args.open) openBrowser(url);
      }
    } else {
      const pid = readPid();
      if (pid) {
        process.stdout.write(`Ya corre / Already running (pid ${pid})\n`);
        process.exit(0);
      }
      const pid2 = daemonize(args);
      box(
        [
          `devin-pocket v${VERSION}`,
          `Iniciado / Started (pid ${pid2})`,
          `http://${host}:${port}`,
          isLoopback(host)
            ? ''
            : 'Protegida por emparejamiento / Protected by pairing — sin TLS / no TLS',
        ].filter(Boolean),
      );
      if (!isLoopback(host)) await showPairing(args.open, true);
      else if (args.open) openBrowser(`http://${host}:${port}`);
    }
    break;
  }
  case 'stop': {
    const pid = readPid();
    if (!pid) {
      process.stdout.write('No está corriendo / Not running\n');
      break;
    }
    stopDaemon(pid);
    try {
      fs.unlinkSync(pidFile());
    } catch {
      // ignore
    }
    process.stdout.write(`Detenido / Stopped (pid ${pid})\n`);
    break;
  }
  case 'restart': {
    const pid = readPid();
    if (pid) {
      stopDaemon(pid);
      await new Promise((r) => setTimeout(r, 800));
    }
    const pid2 = daemonize(args);
    process.stdout.write(`Reiniciado / Restarted (pid ${pid2})\n`);
    break;
  }
  case 'models': {
    const c = await loadCatalog(true);
    const d = c.status === 'loading' ? undefined : c.debug;
    if (d) {
      process.stdout.write(
        `source: ${d.source} · entries: ${d.entryCount} · ${d.durationMs}ms · exit ${d.exitCode ?? '—'}\n` +
          `command: ${d.command}\n` +
          (d.parseError ? `parseError: ${d.parseError}\n` : '') +
          (d.stderrHead
            ? `stderr: ${d.stderrHead.split('\n').slice(0, 5).join('\n        ')}\n`
            : ''),
      );
    }
    if (c.status === 'ready') {
      const pad = (s: unknown, n: number) =>
        String(s ?? '')
          .slice(0, n)
          .padEnd(n);
      process.stdout.write(
        `${pad('uid', 34)}${pad('label', 32)}${pad('tier', 10)}${pad('in', 7)}${pad('out', 7)}mods\n`,
      );
      for (const e of c.entries) {
        process.stdout.write(
          `${pad(e.modelUid, 34)}${pad(e.label, 32)}${pad(e.costTier, 10)}${pad(e.prices?.input, 7)}${pad(e.prices?.output, 7)}${(e.mods ?? []).join(',')}\n`,
        );
      }
    } else if (c.status === 'unavailable') {
      process.stdout.write(`unavailable: ${c.reason}\n`);
    }
    break;
  }
  case 'status': {
    const pid = readPid();
    process.stdout.write(pid ? `Corriendo / Running (pid ${pid})\n` : 'Detenido / Stopped\n');
    break;
  }
  case 'logs': {
    const lines = readLogs(args.lines);
    for (const l of lines) process.stdout.write(`${l}\n`);
    if (args.follow) {
      const file = path.join(stateDir(), 'devin-pocket.log');
      let size = fs.existsSync(file) ? fs.statSync(file).size : 0;
      setInterval(() => {
        try {
          const st = fs.statSync(file);
          if (st.size > size) {
            const fd = fs.openSync(file, 'r');
            const buf = Buffer.alloc(st.size - size);
            fs.readSync(fd, buf, 0, buf.length, size);
            fs.closeSync(fd);
            process.stdout.write(buf.toString('utf8'));
            size = st.size;
          }
        } catch {
          // ignore
        }
      }, 1000);
    }
    break;
  }
  case 'doctor': {
    const r = await doctorReport({
      port,
      host,
      agentCommand: args.agent ?? process.env.DEVIN_POCKET_AGENT ?? fileConfig.agentCommand,
      processModel: args.processModel ?? fileConfig.agentProcessModel,
      serverPid: readPid() ?? undefined,
    });
    const icon = { ok: '✓', warn: '!', fail: '✗', skip: '·' } as const;
    for (const c of r.checks) {
      process.stdout.write(`${icon[c.status]} ${c.label.padEnd(28)} ${c.detail ?? ''}\n`);
      if (c.fix) process.stdout.write(`    → ${c.fix}\n`);
    }
    process.stdout.write(`\nResumen / Summary: ${r.summary}\n`);
    break;
  }
  case 'open': {
    await showPairing(true);
    break;
  }
  case 'version':
    process.stdout.write(`devin-pocket ${VERSION}\n`);
    break;
  default:
    process.stdout.write(
      `devin-pocket — Devin en tu navegador / Devin in your browser

Uso / Usage:
  devin-pocket start [--port N] [--host H] [--cwd DIR] [--agent CMD] [--process-model auto|daemon|in-process] [--no-open] [--dev] [--foreground] [--qr=ascii]
  devin-pocket stop | restart | status | logs [-f] [-n N] | doctor | models | open | version | help
  devin-pocket update [--check] [--version X] [--yes]
  devin-pocket pair [--qr=ascii] [--port N]
  devin-pocket devices [revoke <id|all>]
  devin-pocket agents [list] | agents create --name N [--scopes a,b] | agents revoke <id>

Sin comando = start · No command = start
`,
    );
}
