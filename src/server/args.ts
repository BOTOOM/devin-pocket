export interface Args {
  cmd: string;
  port?: number;
  host?: string;
  cwd?: string;
  agent?: string;
  /** `devin acp` process model override: auto|daemon|in-process */
  processModel?: 'auto' | 'daemon' | 'in-process';
  open: boolean;
  dev: boolean;
  foreground: boolean;
  follow: boolean;
  lines: number;
  check?: boolean;
  version?: string;
  yes?: boolean;
  qr?: 'ascii';
  revoke?: string;
  agentAction?: 'create' | 'list' | 'revoke';
  agentName?: string;
  agentScopes?: string;
  agentId?: string;
}

export function parseArgs(argv: string[]): Args {
  const a: Args = {
    cmd: argv[0] && !argv[0].startsWith('-') ? argv[0] : 'start',
    open: true,
    dev: false,
    foreground: false,
    follow: false,
    lines: 100,
  };
  const rest =
    a.cmd === 'start' && argv[0] === 'start'
      ? argv.slice(1)
      : argv.slice(a.cmd === argv[0] ? 1 : 0);
  for (let i = 0; i < rest.length; i++) {
    const t = rest[i];
    if (t === '--qr=ascii') {
      a.qr = 'ascii';
      continue;
    }
    if (a.cmd === 'devices' && t === 'revoke') {
      a.revoke = rest[++i];
      if (!a.revoke || a.revoke.startsWith('-'))
        throw new Error('revocar requiere un id o all / revoke requires an id or all');
      continue;
    }
    if (a.cmd === 'agents' && t && !t.startsWith('-')) {
      if (!a.agentAction && (t === 'create' || t === 'list' || t === 'revoke')) {
        a.agentAction = t;
        continue;
      }
      if (a.agentAction === 'revoke' && !a.agentId) {
        a.agentId = t;
        continue;
      }
    }
    switch (t) {
      case '--port':
        a.port = Number(rest[++i]);
        break;
      case '--check':
        a.check = true;
        break;
      case '--yes':
        a.yes = true;
        break;
      case '--host':
        a.host = rest[++i];
        break;
      case '--name':
        a.agentName = rest[++i];
        break;
      case '--scopes':
        a.agentScopes = rest[++i];
        break;
      case '--cwd':
        a.cwd = rest[++i];
        break;
      case '--agent':
        a.agent = rest[++i];
        break;
      case '--process-model': {
        const v = rest[++i];
        if (v === 'auto' || v === 'daemon' || v === 'in-process') a.processModel = v;
        else throw new Error('--process-model: auto | daemon | in-process');
        break;
      }
      case '--no-open':
        a.open = false;
        break;
      case '--dev':
        a.dev = true;
        a.foreground = true;
        a.open = false;
        break;
      case '--foreground':
        a.foreground = true;
        break;
      case '-f':
      case '--follow':
        a.follow = true;
        break;
      case '-n':
        a.lines = Number(rest[++i]);
        break;
      case '-h':
      case '--help':
        a.cmd = 'help';
        break;
      case '-v':
      case '--version':
        if (a.cmd === 'update' && t === '--version') {
          const version = rest[++i];
          if (!version || version.startsWith('-')) throw new Error('--version requires a version');
          a.version = version;
        } else a.cmd = 'version';
        break;
      default:
        break;
    }
  }
  return a;
}

/**
 * Re-serialize an Args as a `start` command argv. Used to build supervisor and
 * supervised-child command lines so `restart` (or any cmd) always yields `start`.
 */
export function serializeArgs(a: Args): string[] {
  if (a.cmd === 'pair' || a.cmd === 'devices' || a.cmd === 'open' || a.cmd === 'agents') {
    return [
      a.cmd,
      ...(a.agentAction ? [a.agentAction] : []),
      ...(a.agentId ? [a.agentId] : []),
      ...(a.revoke ? ['revoke', a.revoke] : []),
      ...(a.agentName ? ['--name', a.agentName] : []),
      ...(a.agentScopes ? ['--scopes', a.agentScopes] : []),
      ...(a.port !== undefined ? ['--port', String(a.port)] : []),
      ...(a.host ? ['--host', a.host] : []),
      ...(a.qr ? ['--qr=ascii'] : []),
    ];
  }
  if (a.cmd === 'update') {
    return [
      'update',
      ...(a.check ? ['--check'] : []),
      ...(a.version ? ['--version', a.version] : []),
      ...(a.yes ? ['--yes'] : []),
    ];
  }
  const out = ['start'];
  if (a.port !== undefined) out.push('--port', String(a.port));
  if (a.host !== undefined) out.push('--host', a.host);
  if (a.cwd !== undefined) out.push('--cwd', a.cwd);
  if (a.agent !== undefined) out.push('--agent', a.agent);
  if (a.processModel !== undefined) out.push('--process-model', a.processModel);
  if (!a.open) out.push('--no-open');
  if (a.qr) out.push('--qr=ascii');
  return out;
}
