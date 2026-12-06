# ACP and Devin CLI integration changelog

Record the last upstream review and what devin-pocket actually supports. Add
new reviews newest first. Keep these three statuses separate:

- **Published upstream:** what release notes and schemas describe. This is not
  evidence that `devin acp` exposes it.
- **Runtime-verified (`initialize`/RPC):** what a specific CLI build advertises
  or does. Record the CLI version, platform, process model, and observed
  capabilities or RPC results. Mark it **Not verified** if no probe ran.
- **Integrated in devin-pocket:** what the app uses, with the Pocket version or
  commit and any minimum CLI version or capability gate.

Upstream sources: [Devin CLI stable changelog](https://docs.devin.ai/cli/changelog/stable),
[stable distribution manifest](https://static.devin.ai/cli/current/manifest.json),
[@agentclientprotocol/sdk releases](https://github.com/agentclientprotocol/typescript-sdk/releases),
and [ACP schema releases](https://github.com/agentclientprotocol/agent-client-protocol/releases).

## 2026-12-06 — devin-pocket v0.13.0

Reviewed against [`6e6599c`](https://github.com/BOTOOM/devin-pocket/commit/6e6599cca5b50a166682ca3ae97db89e81256d7c).

- **Published upstream:** Devin CLI stable [3000.16.16](https://github.com/CognitionAI/devin-cli/releases/tag/3000.16.16),
  SDK [2.12.1](https://github.com/agentclientprotocol/typescript-sdk/releases/tag/v2.12.1),
  ACP schema [v1.35.0](https://github.com/agentclientprotocol/agent-client-protocol/releases/tag/schema-v1.35.0),
  and experimental ACP v2 schema [v2.0.0-beta.4](https://github.com/agentclientprotocol/agent-client-protocol/releases/tag/schema-v2.0.0-beta.4).
- **Runtime-verified (`initialize`/RPC): Not verified.** The `devin` binary was
  unavailable in the audit environment.
- **Integrated in devin-pocket:** SDK [1.9.0](https://github.com/agentclientprotocol/typescript-sdk/releases/tag/v1.9.0)
  (ACP v1 schema v1.26.0). Since v0.12.0 ([`ee5f545`](https://github.com/BOTOOM/devin-pocket/commit/ee5f54575cdbbb6743984abbc3ea2000affc8ef3)),
  Pocket detects daemon mode support (CLI ≥3000.13.4) and handles session-scoped
  elicitation forms.

| Capability | Decision |
| --- | --- |
| `session/resume` and structured closed-channel errors | Verify whether the latest CLI advertises `resume` and how it reports channel closure. Prefer reattaching to known sessions without resending prompts; keep `session/load` for cold opens. |
| Stable v1 `subagents` and `plan` capabilities | Verify that Devin sends `subagent_update` and session-directed messages, and `plan_update`/`plan_removed`, when the client opts in. Pocket currently renders the legacy `plan` update. |
| `/fork` and `/revert` step pickers; external-directory approval | Future candidates. CLI release notes describe the UX; verify what the agent exposes over ACP before adding native controls. |
| Per-session HTTP/SSE MCP servers | Future, opt-in. Devin documents MCP servers supplied with `session/new` or `session/load`; Pocket sends an empty list. This is separate from MCP-over-ACP. |
| SDK 2.x and experimental ACP v2 | Defer. SDK 2.x removes the legacy connection classes and needs a migration, but does not require switching the wire protocol from ACP v1. |
| Unstable `session/archive`, `session/status`, and `session/set_title` | Defer until there's a concrete use case and the runtime support is verified. |
