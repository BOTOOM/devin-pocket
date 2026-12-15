# Devin Pocket

[English](https://github.com/BOTOOM/devin-pocket/blob/main/README.md) · [Español](https://github.com/BOTOOM/devin-pocket/blob/main/README.es.md)

[Website](https://devin-pocket.edwardiaz.dev) · [Install guides](https://devin-pocket.edwardiaz.dev/#install) · [npm](https://www.npmjs.com/package/devin-pocket)

A mobile-first browser UI for Devin CLI over ACP, on Android/Termux, Linux and macOS.

[![npm version](https://img.shields.io/npm/v/devin-pocket)](https://www.npmjs.com/package/devin-pocket)
[![npm downloads](https://img.shields.io/npm/dm/devin-pocket)](https://www.npmjs.com/package/devin-pocket)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](https://github.com/BOTOOM/devin-pocket/blob/main/LICENSE)
[![CI](https://img.shields.io/github/actions/workflow/status/BOTOOM/devin-pocket/ci.yml?branch=main&label=CI)](https://github.com/BOTOOM/devin-pocket/actions/workflows/ci.yml)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22-green)](https://nodejs.org/)

**Unofficial community project. Not affiliated with Cognition.**

## What it is and features

One local Node.js process serves a React PWA over HTTP/WebSocket and manages a
`devin acp` child over stdio using Agent Client Protocol. After installation,
everyday interaction happens in the browser, not a terminal. The host and CLI
must remain running; the PWA is not an offline agent.

- Create, list, search, resume, rename and close sessions; workspace selection.
- Streaming Markdown, tools/code/diffs, permission requests and task plans.
- Queued messages, cancellation, configurable direct/queue sending and capability-dependent send-now steering.
- Model, reasoning and Fast controls when exposed by the agent; price comparison.
- File mentions, image attachments and an agent command palette.
- Light/dark/system themes, Spanish and English UI (Spanish by default).
- Diagnostics, logs, model/pricing reports and an installable PWA shell.

Features depend on CLI/model capabilities. Prices come from authenticated
`devin models list --format json`; missing prices are not invented. Session
history comes from ACP, not a separate Pocket database.

## Requirements

- Node.js **22+** for the installed app, npm or pnpm, and a modern browser.
- [Devin CLI](https://cli.devin.ai/) and a Devin account authorized in the app or
  with `devin auth login`. No separate Pocket account or API key.
- Linux/macOS; Android uses Termux with Ubuntu/proot for the glibc CLI.
  The Android installer accepts **ARM64 or x86_64**, not 32-bit devices.
- Internet access for installation, authentication and agent operation.
- Optional Termux:API plus the `termux-api` package for wake lock.

## Installation

### npm, npx or pnpm

```sh
npx devin-pocket
# Or install globally:
npm i -g devin-pocket
# Or:
pnpm add -g devin-pocket
```

For pnpm global-bin/PATH errors, run `pnpm setup`, then open a new shell or load
its environment changes. In proot, `~/.profile` may not be sourced: ensure the
global bin directory is on PATH. npm global installs need a writable prefix.

### General installer

Platform guides: [Linux](https://devin-pocket.edwardiaz.dev/docs/linux) ·
[macOS](https://devin-pocket.edwardiaz.dev/docs/macos).

```sh
curl -fsSL https://raw.githubusercontent.com/BOTOOM/devin-pocket/main/install.sh | bash
```

Review scripts before executing them. Supports Linux, macOS, Termux and proot;
installs Node.js if needed (macOS needs Homebrew already installed), prefers pnpm
and falls back to npm. It only prints installation instructions if Devin CLI is
missing; it does **not** install Devin CLI or start Pocket. For complete Android
setup, use the next installer.

Node selection: if absent, install **Node 26 LTS**; if the installed major is below
24, try upgrading to **Node 24 LTS**; leave **24+** unchanged. If upgrading is
unavailable or fails, Node **22/23** continues with a warning and manual upgrade
instructions; missing Node or a major below **22** is an error. The packaged app's
runtime minimum remains **22**. Native Termux uses the available `pkg install nodejs-lts`
package because `pkg` cannot select a major. On macOS, Homebrew currently provides
26 as `node` (there is no `node@26` formula yet) and 24 as `node@24`; add the printed
formula `bin` directory to your shell's PATH when prompted.

### Android/Termux from scratch, without cloning

See the [Android/Termux installation guide](https://devin-pocket.edwardiaz.dev/docs/android-termux)
for the complete walkthrough.

1. Install **Termux** from [official GitHub releases](https://github.com/termux/termux-app/releases).
   Use Android 7+ and ARM64/x86_64. Optional Termux:Widget and Termux:API APKs must
   come from the same source; do not mix GitHub and F-Droid signatures. Installing
   APKs and authorizing your account are manual steps.
2. In **normal Termux**, not Ubuntu/proot, run:

   ```sh
   pkg update -y && pkg install -y curl && \
     curl -fsSL https://raw.githubusercontent.com/BOTOOM/devin-pocket/main/install-termux.sh | bash
   ```

   Updates Termux only when `curl` or `proot-distro` are missing, creates Ubuntu
   (24.04 with the newer proot-distro interface) or reuses any already installed
   Ubuntu/Debian distro — even under a different `--distro` name — updates the
   distro only on a fresh install, prepares Node.js using the
   26-if-missing / 24-if-below-24 / keep-24+ policy above and installs
   build tools that are missing, and installs the official Devin CLI if missing. It chooses the
   highest stable npm version at least **seven days old**. Only npm E404 falls
   back to building a `main` source archive. If the package exists but no version
   is old enough, it stops: select `--source` or `--package` explicitly.

   Source builds use the lockfile and supply-chain rules and need more time,
   memory/storage and downloads. No `git clone`, Ubuntu deletion or automatic
   Pocket start/restart. Existing launchers are preserved. If Pocket is running
   in the selected Ubuntu, stop it when safe before retrying. The installer does
   not request/store passwords or API keys; authorization happens later.
3. Start from Termux and open `http://127.0.0.1:7777`:

   ```sh
   devin-pocket
   devin-pocket doctor
   devin-pocket logs
   ```

   The host-side launcher enters the selected Ubuntu with the required PATH and
   forwards all arguments. `devin-pocket-ubuntu` remains an alias with the same
   behavior. If an unrelated `devin-pocket` command already exists, the installer
   keeps it and prints a notice: use `devin-pocket-ubuntu` instead. Existing
   launchers and the Termux:Widget shortcut are preserved. Tap **Inicia sesión en
   Devin** / **Sign in to Devin**.

Download the script to pass installer options:

```sh
curl -fsSL https://raw.githubusercontent.com/BOTOOM/devin-pocket/main/install-termux.sh -o install-termux.sh
bash install-termux.sh --help
bash install-termux.sh --source main
bash install-termux.sh --package devin-pocket@0.2.0
bash install-termux.sh --package "$HOME/devin-pocket-0.2.0.tgz"
bash install-termux.sh --source main --distro ubuntu --no-upgrade
```

| Option | Meaning |
| --- | --- |
| `--source REF` | Build a public branch, tag or commit of BOTOOM/devin-pocket. |
| `--package SPEC` | Exact `devin-pocket@VERSION`, HTTPS tarball URL or existing local `.tgz`. |
| `--distro NAME` | Ubuntu/Debian distro name to create/reuse; default `ubuntu`; without it, any installed compatible distro is reused. |
| `--no-upgrade` | Skip general upgrades (only applies to fresh installs anyway), still install prerequisites. |
| `--help`, `-h` | Help without installing. |

`--source` and `--package` are mutually exclusive. For a branch-specific installer,
download the script from that branch as well as passing it to `--source`.

### From source or a local tarball

Use a current Node.js 24 release for development/release tools; the packaged app
supports Node.js 22+. Enable Corepack if available or install the pinned pnpm:

```sh
git clone https://github.com/BOTOOM/devin-pocket.git
cd devin-pocket
npm i -g pnpm@12.6.0
pnpm install --frozen-lockfile
pnpm run build
pnpm pack
npm install -g ./devin-pocket-*.tgz
devin-pocket doctor
devin-pocket start
```

Use npm for the tarball's global link: `pnpm add -g <tgz>` has been a silent no-op
in some proot environments. An existing tarball works with
`npm install -g /path/to/devin-pocket-VERSION.tgz`. From a built checkout,
`DEVIN_POCKET_LOCAL=1 bash install.sh` installs the directory containing the
script, **not** an arbitrary local tarball.

## Quick start and first login

```sh
devin-pocket start
# Open http://127.0.0.1:7777 if the browser does not open.
```

No command also means start. Normal start runs a background supervisor that
retries crashes with backoff (not indefinitely). Tap **Inicia sesión en Devin** /
**Sign in to Devin** in the PWA and authorize your account in the browser. If
needed, run `devin auth login` on the server host. Select a workspace/session and
send a prompt. Install the PWA through your browser when supported; the host must
remain running.

## CLI reference

| Command | Behavior |
| --- | --- |
| `start` (default) | Start supervisor and open browser. |
| `stop` | Stop the process tracked by the pidfile. |
| `restart` | Stop it, then start a new supervisor using supplied options. |
| `status` | Report whether the tracked process is running. |
| `logs` | Print the last 100 application log entries by default. |
| `doctor` | Check runtime, CLI/auth/ACP, paths, ports and permissions. |
| `models` | Refresh and print model/pricing diagnostics. |
| `open` | Open `http://127.0.0.1:PORT`, even with a custom host. |
| `agents` | Create, list and revoke scoped machine-API credentials. |
| `version` | Print installed package version. |
| `help` | Show usage. |

| Flag | Use/default |
| --- | --- |
| `--port N` | Server port: config or `7777`; also doctor/open. |
| `--host H` | Listen address: config or `127.0.0.1`; also doctor. |
| `--cwd DIR` | ACP working directory: current directory by default. |
| `--agent CMD` | Agent command: overrides env/config; default `devin acp`. |
| `--no-open` | Do not open browser on start. |
| `--foreground` | Run start in foreground instead of daemonizing. |
| `--dev` | Foreground development start, no automatic browser. |
| `-f`, `--follow` | Follow application logs (`logs`). |
| `-n N` | Log entry count (`logs`), default `100`. |
| `-h`, `--help` | Show help. |
| `-v`, `--version` | Print version. |

Start options apply to `start`/`restart` where relevant. Restart creates a
supervisor, not an earlier foreground mode, and does not remember earlier flags.

```sh
devin-pocket start --cwd "$HOME/project" --port 7778 --no-open
devin-pocket logs -f -n 50
devin-pocket stop
```

## Per-session working folder

**New session** opens a folder picker before any ACP session or message is created.
Choose a saved folder or browse, review its full path, then select **Start session**.
**Cancel** creates nothing. The chosen folder belongs to that session; changing the
choice for a later session does not move existing sessions. The chat header shows
the session's folder (hover for the full path).

Your browser remembers recent folders and preselects the last one you used. Without
a previous choice, `devin-pocket start --cwd /absolute/path` sets the **suggested
default**, not a global session folder; otherwise the server's launch directory is
suggested. Folders must exist and be inside the server user's home directory or a
workspace listed in `config.json`. Paths and allowed roots are resolved through
symlinks before validation; a symlink cannot escape those allowed roots.

## Configuration and environment

Optional config: `$XDG_CONFIG_HOME/devin-pocket/config.json`, default
`~/.config/devin-pocket/config.json`. Missing/invalid config falls back to defaults.

```json
{
  "port": 7777,
  "host": "127.0.0.1",
  "agentCommand": "devin acp",
  "workspaces": [],
  "theme": "system",
  "showThoughts": false,
  "lang": "es"
}
```

Workspace entries have `path`, `name` and optional numeric `lastUsedAt`. The
schema accepts `theme`, `showThoughts` and `lang`, but UI preferences are managed
in browser storage; do not rely on those config fields to set the UI.

| Variable | Purpose |
| --- | --- |
| `DEVIN_POCKET_AGENT` | Agent command: `--agent` takes precedence, then env, then config. |
| `DEVIN_POCKET_VERBOSE=1` | Also write application logs to stderr. |
| `XDG_CONFIG_HOME` | Config base; default `~/.config`. |
| `XDG_STATE_HOME` | State base; default `~/.local/state`. |
| `XDG_CACHE_HOME` | Cache base; default `~/.cache`. |
| `DEVIN_POCKET_MODELS_FILE` | Development: catalog JSON fixture instead of CLI. |
| `DEVIN_POCKET_LOCAL=1` | General installer: install its own source directory. |

State is in the `devin-pocket` subdirectory: `server.pid`, `titles.json` (rename
fallback), `devin-pocket.log`, `devin-acp.stderr.log`, `daemon.out.log`. Model cache:
`$XDG_CACHE_HOME/devin-pocket/models.json`, default `~/.cache/devin-pocket/models.json`,
fresh for 24 hours. `DEVIN_POCKET_SUPERVISOR` and `DEVIN_POCKET_DAEMON` are internal
process markers, not user settings; Termux/proot also uses platform detection markers.

## Windows (experimental)

Native Windows hosting is **experimental**, not yet verified on real hardware.
Use PowerShell in Windows Terminal with Node.js 22+ (24+ recommended) and the official
[Devin CLI for Windows](https://docs.devin.ai/work-with-devin/devin-cli).

```powershell
irm https://raw.githubusercontent.com/BOTOOM/devin-pocket/main/install.ps1 | iex
```

The installer does not install Node automatically. If missing, it prints
`winget install OpenJS.NodeJS.LTS --version 26.13.1` for Node 26. If an installed
Node major is below 24, it instead suggests
`winget upgrade OpenJS.NodeJS.LTS --version 24.22.1`. Node 22/23 continues with a
warning; Node below 22 is rejected. Existing Node 24+ is unchanged.
It requires `devin.exe` on PATH; install Devin
with `irm https://static.devin.ai/cli/setup.ps1 | iex`, then reopen PowerShell.
To explicitly let Pocket's installer run the Devin installer, download
`install.ps1` and run `./install.ps1 -InstallDevin`. Use `-Version 0.5.0` to select
a Pocket version instead of `latest`.

Manual Pocket installation and launch:

```powershell
npm.cmd install -g devin-pocket@latest
devin-pocket start
devin-pocket doctor
devin-pocket logs
devin-pocket stop
```

Open `http://127.0.0.1:7777` and sign in through the app. If PowerShell execution
policy blocks npm's `.ps1` shim, use `devin-pocket.cmd` instead. Do not weaken
execution policy globally. Keep loopback binding: it does not require device
pairing, and there is no built-in TLS. See the security section below.

- Config: `%APPDATA%\devin-pocket\config.json`.
- State/logs/pidfile: `%LOCALAPPDATA%\devin-pocket\state`.
- Model cache: `%LOCALAPPDATA%\devin-pocket\cache`.
- `XDG_CONFIG_HOME`, `XDG_STATE_HOME`, `XDG_CACHE_HOME` override those locations.
- Agent discovery uses PATH/PATHEXT, preferring native executables. `.cmd`/`.bat`
  **agent** launchers are rejected; use `devin.exe` or a quoted native executable
  path in `--agent`. No undocumented Devin install directories are guessed.
- Stop/restart uses `taskkill /T /F` for the daemon tree; shutdown is forceful,
  not a graceful signal-driven shutdown. Save work before stopping.
- No Termux-like Windows widget is provided. WSL is not officially supported.

## Termux tips

- Wake lock is best effort via `termux-wake-lock`; install Termux:API and run
  `pkg install termux-api` in Termux if needed.
- The zero-clone installer creates `~/.shortcuts/Devin Pocket` for optional
  Termux:Widget; existing shortcuts/launchers are not overwritten.
- The general installer offers a direct shortcut only if the shortcuts directory
  exists; in proot it prints instructions instead.
- Disable battery optimization for Termux and Termux:API. Android can still kill
  processes under memory pressure. Termux:Boot can run your launcher if separately
  configured; the installer does not configure boot startup.

## On-device voice dictation

The composer microphone inserts editable text at the cursor; it never sends a
message. Spanish and English follow the app language by default, or choose
Auto/Español/English in **Settings → Voice dictation**. Stop finishes a recording
(up to 60 seconds); cancel discards it.

Pocket prefers the browser's strictly on-device SpeechRecognition, offering a
local language-pack install when needed. Otherwise it asks once before downloading
Whisper base (~80–160 MB per backend). Whisper runs in a Web Worker using WebGPU
fp16 when available, otherwise WASM q8. Audio stays in your browser, never uploaded
to Pocket or a speech service. Runtime assets ship with Pocket, not a CDN.

The host fetches allowlisted model files from a fixed Hugging Face revision once,
atomically caching them under the Pocket cache directory's `models/`. Each browser
caches its copy across reloads. **Delete downloaded model** clears this browser's
model and consent; the host retains its copy to avoid another internet download.
Browser storage eviction or manual deletion may require copying it from the host
again. Model downloads require pairing when network authentication is enabled.

Microphone access needs **localhost or HTTPS**. On plain HTTP LAN addresses,
Pocket explains the restriction: use Gboard/iOS keyboard dictation instead, or
open Pocket through localhost/HTTPS. Pairing does not provide HTTPS. Local speech,
WebGPU, storage and microphone support vary by browser; WASM is the portable fallback.

## Security and remote access

Default binding: **127.0.0.1:7777** needs no device pairing and rejects unexpected
Host headers to prevent DNS rebinding. Devin login authenticates the agent;
device pairing separately protects Pocket clients when binding beyond loopback.

`devin-pocket start --host 0.0.0.0` enables pairing protection for every API and
WebSocket. The terminal prints a QR, URLs and a short code valid for ten minutes,
usable once. The app shell remains public, but it cannot access agent data without
a paired device. Scan the QR to pair automatically, or open Pocket and enter the
code (with or without its dash/spaces). You can optionally name your device.
The link token is removed from the address bar immediately. Invalid, expired or
rate-limited attempts show instructions without connecting to the agent.

In **Settings → Devices**, see paired dates, last activity and the current-device
badge. Revoke one device, revoke all others, or unpair this device; revocation
disconnects it and returns its browser to the pairing screen. **New access QR**
opens a scannable QR with a live countdown, copy buttons and regeneration. It uses
the address you opened (including an HTTPS proxy); server addresses are listed as
alternatives. While the dialog is open, newly paired devices appear automatically.

```sh
devin-pocket pair                 # a fresh QR/code from the running server
devin-pocket pair --qr=ascii      # plain block fallback; non-TTY output is text only
devin-pocket devices
devin-pocket devices revoke <id>
devin-pocket devices revoke all
```

The local CLI authenticates with a private `admin.token` in the state directory.
Paired credentials are HttpOnly/SameSite=Strict cookies; only SHA-256 hashes are
stored in `devices.json` (both files use mode 0600). Devices expire after 30 days
without use. Revocation immediately disconnects their WebSockets. Treat pairing
URLs/codes as secrets: anyone redeeming one gains full Pocket/agent access.

**Pairing does not provide TLS.** Do not expose Pocket directly to the public
internet; use an HTTPS, access-controlled tunnel/proxy. Plain LAN HTTP can expose
pairing codes/cookies to observers and may lose secure-context/PWA features.
Forwarded HTTPS is trusted only from a loopback socket. Review permissions and
reports/logs before sharing: they can contain paths and project information.

## Machine API for other agents

Pocket can act as a small gateway for another program or AI agent:

`remote agent → HTTPS tunnel → Pocket /api/v1 → ACP → Devin`

Machine clients do not use browser pairing cookies or a Devin API key. Use this order:

1. Start Pocket on the host, for example `devin-pocket start` (add your normal remote-host
   flags if needed).
2. Expose it through your HTTPS/access-controlled tunnel only if the agent is remote.
3. While that server is running, create a separate scoped credential on the same host:

```sh
devin-pocket agents create \
  --name my-remote-agent \
  --scopes sessions:read,sessions:write,prompts:write
devin-pocket agents list
devin-pocket agents revoke <id>
```

4. In Pocket Settings → API & MCP, choose whether machine agents may create sessions or
   change modes, and which modes are allowed.
5. Give the agent the tunnel URL plus the token.

The plaintext `dpa_...` token is printed only once; only its SHA-256 hash is stored.
Scopes are `sessions:read` (list/read sessions, runs, events and transcripts), `sessions:write`
(create/open/cancel) and `prompts:write` (send prompts). Use
`Authorization: Bearer dpa_...` on every `/api/v1` request.

Core endpoints:

| Endpoint | Behavior |
| --- | --- |
| `GET /api/v1/sessions` | list known/open sessions |
| `POST /api/v1/sessions` | create a session with `{"cwd":"...","mode":"smart"}` (`mode` optional) |
| `GET /api/v1/sessions/:id` | read session status |
| `POST /api/v1/sessions/:id/open` | attach/load with `{"cwd":"..."}` |
| `POST /api/v1/sessions/:id/mode` | change mode with `{"mode":"smart"}` |
| `GET /api/v1/sessions/:id/events?afterSeq=N` | incremental open-session events (up to 200) |
| `GET /api/v1/sessions/:id/transcript` | machine-friendly transcript summary |
| `POST /api/v1/sessions/:id/prompts` | start a text prompt asynchronously |
| `GET /api/v1/runs/:runId` | poll run status |
| `POST /api/v1/sessions/:id/cancel` | cancel the active turn |

Example:

```sh
curl -X POST "$POCKET/api/v1/sessions" \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"cwd":"/home/me/project"}'

curl -X POST "$POCKET/api/v1/sessions/$SESSION/prompts" \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"text":"Summarize this repository","clientRequestId":"run-42"}'

curl "$POCKET/api/v1/runs/$RUN" -H "Authorization: Bearer $TOKEN"
```

Prompt submission returns `202` and a run id because a Devin turn may take minutes.
`clientRequestId` is an in-memory idempotency key: retrying the same value returns
the original run instead of duplicating the prompt. Run states are `running`,
`awaitingPermission`, `awaitingInput`, `done`, `cancelled` or `error`. Runs are not persisted across
a Pocket restart. A busy session rejects a second machine prompt with
`409 session_busy`; wait for the active run or cancel it.

Events use monotonically increasing `seq` values for an open session. Poll
`events?afterSeq=<lastSeq>` and keep the newest returned `seq`; only the latest
500 events are retained, so a response with `truncated: true` means you should
resync from `afterSeq=0` or use the transcript. A `transcriptReset` event means
Pocket rewound or reloaded the session history; discard incremental state and resync
from the transcript. Binary media/resource
payloads are redacted and long strings are truncated in event responses. The transcript is a reduced,
machine-friendly projection of user/assistant text, thoughts, tool status,
command output, locations and diffs. Both endpoints require the session to be
open in Pocket.

Machine session responses include `currentMode` and the offered `modes`. Mode control is
limited by the server-side API & MCP policy in Settings. By default agents may create
sessions but may not change modes; enabling mode changes allows only the mode ids selected
there (`smart` initially, never `bypass` unless explicitly enabled). This policy only
limits machine clients; the normal Pocket UI can still use every mode offered by the agent. If creation with a
mode fails, Pocket removes the newly created empty session instead of leaving it in the
wrong mode.
Because that cleanup needs agent session-delete support, older agents can instead create the
session first and then call the mode endpoint.

The machine API is credential-protected even on loopback, but it is still not a
public-internet API by itself. Expose it only through your HTTPS/access-controlled
tunnel. Approval requests are intentionally not auto-approved: when a run enters
`awaitingPermission`, approve or reject it from the normal Pocket UI.

### MCP endpoint

Pocket also exposes a stateless Streamable HTTP MCP endpoint at `POST /mcp`. It uses
the same `Authorization: Bearer dpa_...` credential and scopes as `/api/v1`; there is
no separate MCP credential. The endpoint is intended for remote AI clients behind the
same HTTPS/access-controlled tunnel.

Available tools:

| Tool | Purpose |
| --- | --- |
| `pocket_list_sessions` | list sessions and state |
| `pocket_create_session` | create/open a session in a cwd, optionally with a mode |
| `pocket_open_session` | open/load an existing session |
| `pocket_set_mode` | change a session mode when allowed by policy |
| `pocket_send_message` | start an asynchronous text prompt |
| `pocket_wait_run` | wait up to 120s for a run state |
| `pocket_get_events` | read incremental events by sequence |
| `pocket_get_transcript` | read the machine-friendly transcript |
| `pocket_cancel` | cancel the active turn |

A typical MCP client entry points at `https://your-tunnel.example/mcp` and sends the
token in an `Authorization` header. Exact configuration syntax depends on the client.
`pocket_send_message` is deliberately asynchronous: capture `run.id`, then call
`pocket_wait_run` and `pocket_get_transcript`. Human approval is still required for
permission requests.

## Troubleshooting and FAQ

```sh
devin-pocket doctor
devin-pocket logs -n 100
devin-pocket models
```

**Diagnostics / Diagnóstico** includes checks, logs and a downloadable JSON
report. Model diagnostics show command, source, errors and CLI output. Inspect
reports for sensitive information before attaching them to issues.

- **CLI missing/login blocked?** Install CLI on the host; try `devin auth login`.
- **Port busy?** Stop the existing instance or start with `--port 7778`.
- **Missing prices?** Check authentication and `models`; some models lack prices
  and cached prices can be stale.
- **Missing sessions?** Listings depend on ACP/workspace scope, not a local database.
- **Fast/reasoning/images?** Depend on agent/model capabilities. You can attach up
  to 8 images per message, with a limit of 10 MiB each and 20 MiB combined before
  encoding. The server's WebSocket limit is about 29 MiB per encoded message.
- **No seven-day-old npm release?** Choose `--source main` or explicit
  `--package devin-pocket@VERSION`; npm/npx direct installs do not apply that filter.
- **Offline or a Devin replacement?** No: Pocket is a Devin CLI client.
- **Windows?** Native hosting is experimental; see the Windows section above.

## Updating

```sh
devin-pocket update --check
devin-pocket update
devin-pocket update --version 0.5.0 --yes
```

`--check` only reports the installed/latest versions (exit 0 even when an update is
available). Updating detects npm/pnpm global installations and asks for confirmation;
`--yes` skips the prompt. It stops a running Pocket daemon, installs the target version,
then starts it with its recorded launch options, or defaults for older installations.
If installation fails it still attempts to restart the previous version. It never
updates Devin CLI; use that CLI's own installer. Current or newer versions are left alone.
When the global directory is root-owned (e.g. NodeSource's `/usr`), the install runs
through `sudo` and may ask for your password; without `sudo` it stops early and prints
the manual command instead of failing mid-update. pnpm globals are never elevated —
`pnpm add -g` refuses sudo — so a root-owned pnpm install prints recovery instructions.
pnpm installs pass `--config.minimumReleaseAgeExclude=devin-pocket`, so fresh
devin-pocket releases update immediately while dependencies keep any inherited
release-age guard.

Source checkouts, npx and unknown installations are not modified: rerun your original
installer or rebuild/reinstall the source package. On automated Termux installs, run
`devin-pocket-ubuntu update --check` / `devin-pocket-ubuntu update` from normal Termux.
Alternatively, stop Pocket safely and rerun `install-termux.sh`; its seven-day release
filter still applies, unlike the update command's npm `latest` target.

The server checks for Pocket releases at startup and every 24 hours, caching results in
`~/.cache/devin-pocket/update.json` (or `$XDG_CACHE_HOME/devin-pocket/update.json`).
Settings and Diagnostics show a dismissible notice. Failures are logged without blocking
the app; `DEVIN_POCKET_NO_UPDATE_CHECK=1` disables background checks. Registry requests
honor `npm_config_registry` / `NPM_CONFIG_REGISTRY` and time out after five seconds.

## Roadmap and limitations

Desktop/laptop remote-client workflows are planned. Currently this is a
mobile-first UI served by the local host. Managed remote-access tunnels
and large-list/transcript virtualization remain work to do. Edited permission
commands are currently displayed read-only; agent-dependent capabilities vary.

## Development

Use the pinned pnpm and a current Node.js 24 release.

```sh
pnpm install --frozen-lockfile
pnpm run dev
# Or server + fake agent without Devin login:
pnpm run dev:fake
pnpm run check
pnpm run typecheck
pnpm test
pnpm run build
pnpm run test:e2e
```

`dev` runs Vite on 5173 plus the server. `src/server` owns HTTP/WS and ACP,
`src/shared` the protocol/reducer, `src/web` the React PWA. Rebuild before using
`bin/devin-pocket.mjs`, which loads `dist/server.mjs`.
See [AGENTS.md](https://github.com/BOTOOM/devin-pocket/blob/main/AGENTS.md).

## Contributing

Open [issues](https://github.com/BOTOOM/devin-pocket/issues) with reproduction
steps and sanitized diagnostics; focused PRs are welcome. Keep both READMEs in
sync, use conventional commits and run the checks above. `docs(readme)` triggers
a patch release through semantic-release on main; never hand-edit versions/push tags.
CI commits use `ci:` / `ci(release):` and never release; CI/build/test types and
ci/actions/workflows/release scopes are excluded, including breaking changes.

## License and attribution

Apache License 2.0. See [LICENSE](https://github.com/BOTOOM/devin-pocket/blob/main/LICENSE)
and [NOTICE](https://github.com/BOTOOM/devin-pocket/blob/main/NOTICE). Portions were
ported from **devin-tui**, copyright Mark Fenner, under MIT.
