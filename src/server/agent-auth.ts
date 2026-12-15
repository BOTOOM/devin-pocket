import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  MACHINE_API_SCOPES,
  type MachineAgent,
  type MachineApiScope,
} from '../shared/machine-api.js';
import { stateDir } from './paths.js';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const StoredAgents = z.array(
  z.object({
    id: z.string(),
    name: z.string().max(80),
    scopes: z.array(z.enum(MACHINE_API_SCOPES)),
    createdAt: z.number(),
    lastSeenAt: z.number(),
    tokenHash: z.string().regex(/^[a-f0-9]{64}$/),
  }),
);
type StoredAgent = z.infer<typeof StoredAgents>[number];

export const AGENT_TOKEN_PATTERN = /^dpa_[\w-]{43}$/;

function publicAgent({ tokenHash: _, ...agent }: StoredAgent): MachineAgent {
  return agent;
}

/** Scoped bearer credentials for machine clients. Independent from browser pairing. */
export class AgentAuthStore {
  private agents: StoredAgent[];

  constructor(
    private dir = stateDir(),
    private now = Date.now,
  ) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, 'agents.json');
    this.agents = fs.existsSync(file)
      ? StoredAgents.parse(JSON.parse(fs.readFileSync(file, 'utf8')))
      : [];
    this.save();
  }

  private save(): void {
    const file = path.join(this.dir, 'agents.json');
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
      fs.writeFileSync(temporary, JSON.stringify(this.agents), { mode: 0o600, flag: 'wx' });
      fs.renameSync(temporary, file);
    } finally {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    }
  }

  create(input: { name: string; scopes: MachineApiScope[] }): {
    agent: MachineAgent;
    token: string;
  } {
    if (this.agents.length >= 64) throw new Error('too many machine agents');
    const token = `dpa_${randomBytes(32).toString('base64url')}`;
    const agent: StoredAgent = {
      id: randomUUID(),
      name: input.name.replace(/\p{C}/gu, '').trim().slice(0, 80) || 'Machine agent',
      scopes: [...new Set(input.scopes)],
      createdAt: this.now(),
      lastSeenAt: this.now(),
      tokenHash: hash(token),
    };
    this.agents.push(agent);
    this.save();
    return { agent: publicAgent(agent), token };
  }

  authenticate(token: string | undefined, touch = true): MachineAgent | undefined {
    if (!token || !AGENT_TOKEN_PATTERN.test(token)) return;
    const tokenHash = Buffer.from(hash(token), 'hex');
    const agent = this.agents.find((value) =>
      timingSafeEqual(Buffer.from(value.tokenHash, 'hex'), tokenHash),
    );
    if (!agent) return;
    if (touch) {
      agent.lastSeenAt = this.now();
      try {
        this.save();
      } catch {
        // lastSeenAt is diagnostic; authentication must not depend on rewriting it.
      }
    }
    return publicAgent(agent);
  }

  list(): MachineAgent[] {
    return this.agents.map(publicAgent);
  }

  revoke(id: string): boolean {
    const previous = this.agents;
    this.agents = previous.filter((agent) => agent.id !== id);
    if (previous.length === this.agents.length) return false;
    this.save();
    return true;
  }
}
