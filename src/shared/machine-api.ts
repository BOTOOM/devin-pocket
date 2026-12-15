/** Stable machine-facing API contract exposed under /api/v1. */
import type { SessionEvent } from './protocol.js';

export const MACHINE_API_SCOPES = ['sessions:read', 'sessions:write', 'prompts:write'] as const;
export type MachineApiScope = (typeof MACHINE_API_SCOPES)[number];

export interface MachineAgent {
  id: string;
  name: string;
  scopes: MachineApiScope[];
  createdAt: number;
  lastSeenAt: number;
}

/** Server-side policy controlling what machine clients may do. */
export interface MachinePolicy {
  allowCreateSessions: boolean;
  allowSetMode: boolean;
  /** Mode ids machine clients may select. `bypass` is excluded by default. */
  allowedModes: string[];
}

export interface MachineSession {
  sessionId: string;
  cwd: string;
  title?: string;
  turn: 'idle' | 'working' | 'awaitingPermission' | 'cancelling';
  open: boolean;
  loading: boolean;
  seq: number;
  error?: string;
  currentMode?: string;
  modes?: string[];
}

export type MachineRunStatus =
  | 'running'
  | 'awaitingPermission'
  | 'awaitingInput'
  | 'done'
  | 'cancelled'
  | 'error';

export interface MachineRun {
  id: string;
  sessionId: string;
  status: MachineRunStatus;
  createdAt: number;
  updatedAt: number;
  completedAt?: number;
  stopReason?: string;
  error?: string;
  clientRequestId?: string;
}

export interface MachineSessionEvent {
  seq: number;
  at: number;
  event: SessionEvent;
}

export interface MachineEventsResponse {
  sessionId: string;
  events: MachineSessionEvent[];
  latestSeq: number;
  oldestSeq?: number;
  /** true when `afterSeq` is older than the retained ring buffer */
  truncated: boolean;
}

export interface MachineTranscriptDiff {
  path: string;
  oldText?: string;
  newText: string;
}

export interface MachineTranscriptItem {
  id: string;
  kind: 'user' | 'assistant' | 'thought' | 'tool' | 'system' | 'sessionMessage' | 'subagent';
  text: string;
  at: number;
  streaming?: boolean;
  tool?: {
    id: string;
    kind: string;
    title: string;
    status: string;
    command?: string;
    output: string;
    locations: string[];
    diffs: MachineTranscriptDiff[];
  };
}

export interface MachineTranscriptResponse {
  session: MachineSession;
  items: MachineTranscriptItem[];
}

export interface MachineApiErrorBody {
  error: {
    code: string;
    message: string;
  };
}

export interface CreateAgentResponse {
  agent: MachineAgent;
  /** plaintext credential, returned only once at creation */
  token: string;
}

export interface AgentsResponse {
  agents: MachineAgent[];
}
