import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { MachinePolicy } from '../shared/machine-api.js';
import { stateDir } from './paths.js';

export const DEFAULT_MACHINE_POLICY: MachinePolicy = {
  allowCreateSessions: true,
  allowSetMode: false,
  allowedModes: ['smart'],
};

const StoredPolicy = z.object({
  allowCreateSessions: z.boolean(),
  allowSetMode: z.boolean(),
  allowedModes: z.array(z.string().min(1).max(80)).max(32),
});
const PolicyPatch = StoredPolicy.partial();

/** Server-owned policy for what machine API/MCP clients may control. */
export class MachinePolicyStore {
  private policy: MachinePolicy;

  constructor(private dir = stateDir()) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = this.file();
    if (fs.existsSync(file)) {
      try {
        const parsed = PolicyPatch.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
        this.policy = parsed.success
          ? { ...DEFAULT_MACHINE_POLICY, ...parsed.data }
          : { ...DEFAULT_MACHINE_POLICY };
      } catch {
        this.policy = { ...DEFAULT_MACHINE_POLICY };
      }
    } else {
      this.policy = { ...DEFAULT_MACHINE_POLICY };
    }
    this.save();
  }

  private file(): string {
    return path.join(this.dir, 'machine-policy.json');
  }

  private save(): void {
    const file = this.file();
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
      fs.writeFileSync(temporary, JSON.stringify(this.policy), { mode: 0o600, flag: 'wx' });
      fs.renameSync(temporary, file);
    } finally {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    }
  }

  get(): MachinePolicy {
    return {
      ...this.policy,
      allowedModes: [...this.policy.allowedModes],
    };
  }

  update(input: unknown): MachinePolicy {
    const patch = PolicyPatch.parse(input);
    const previous = this.policy;
    this.policy = { ...this.policy, ...patch };
    this.policy.allowedModes = [...new Set(this.policy.allowedModes)];
    try {
      this.save();
    } catch (error) {
      this.policy = previous;
      throw error;
    }
    return this.get();
  }
}
