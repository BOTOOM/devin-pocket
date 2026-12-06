import { z } from 'zod';
import type { ConversationStep } from '../../shared/protocol.js';

export type StepTarget = { stepId: string } | { userMessageId: string } | { targetNodeId: number };

const id = z.string().min(1);
const node = z.number().int().nonnegative();
const step = z.object({
  stepId: id.nullish(),
  stepNumber: node,
  summary: z.string(),
  kind: z.string().nullish(),
  userMessageId: id.nullish(),
  forkTargetNodeId: node.nullish(),
  revertTargetNodeId: node.nullish(),
});
const steps = z.object({ steps: z.array(z.unknown()) });
export const forkResult = z.object({ forkedSessionId: id });
export const previewResult = z.object({
  fileActions: z.array(
    z.object({
      path: z.string(),
      kind: z.object({ type: z.enum(['restore', 'delete', 'recreate']) }),
    }),
  ),
  irreversibleWarnings: z.array(z.object({ description: z.string() })),
  conflicts: z.array(z.object({ description: z.string() })),
});
export const revertResult = z.object({
  outcomes: z.array(
    z.object({
      path: z.string(),
      status: z.string(),
      reason: z.string().optional(),
      error: z.string().optional(),
    }),
  ),
});

export interface AgentStep {
  display: ConversationStep;
  forkTarget?: StepTarget;
  revertTarget?: StepTarget;
}

export function parseSteps(result: unknown, byUserMessageId: boolean): AgentStep[] {
  const parsed: AgentStep[] = [];
  const seen = new Set<string>();
  for (const row of steps.parse(result).steps) {
    const entry = step.safeParse(row);
    if (!entry.success) continue;
    const s = entry.data;
    const common = s.stepId
      ? { stepId: s.stepId }
      : byUserMessageId && s.userMessageId
        ? { userMessageId: s.userMessageId }
        : undefined;
    const forkTarget =
      common ?? (s.forkTargetNodeId == null ? undefined : { targetNodeId: s.forkTargetNodeId });
    const revertTarget =
      s.revertTargetNodeId === null
        ? undefined
        : (common ??
          (s.revertTargetNodeId == null ? undefined : { targetNodeId: s.revertTargetNodeId }));
    const target = common ?? forkTarget ?? revertTarget;
    if (!target) continue;
    const key = JSON.stringify(target);
    if (seen.has(key)) continue;
    seen.add(key);
    parsed.push({
      display: {
        id: key,
        ...(byUserMessageId && s.kind !== 'questionAnswer' && s.userMessageId
          ? { userMessageId: s.userMessageId }
          : {}),
        stepNumber: s.stepNumber,
        summary: s.summary,
        fork: forkTarget !== undefined,
        revert: revertTarget !== undefined,
      },
      forkTarget,
      revertTarget,
    });
  }
  return parsed;
}
