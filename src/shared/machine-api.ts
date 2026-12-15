/** Stable machine-facing API contract exposed under /api/v1. */

export const MACHINE_API_SCOPES = ['sessions:read', 'sessions:write', 'prompts:write'] as const;
export type MachineApiScope = (typeof MACHINE_API_SCOPES)[number];

export interface MachineAgent {
  id: string;
  name: string;
  scopes: MachineApiScope[];
  createdAt: number;
  lastSeenAt: number;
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
