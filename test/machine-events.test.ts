import { expect, it } from 'vitest';
import { sanitizeMachineEvent, truncateMachineString } from '../src/server/machine-events.js';

it('truncates long machine event strings idempotently', () => {
  const once = truncateMachineString('x'.repeat(20_100));
  expect(once).toContain('[truncated 100 chars]');
  expect(truncateMachineString(once)).toBe(once);
});

it('keeps redaction metadata when sanitize is applied twice', () => {
  const event = {
    type: 'userPrompt' as const,
    id: 'prompt-1',
    blocks: [{ type: 'image' as const, data: 'aGVsbG8=', mimeType: 'image/png' }],
  };
  const once = sanitizeMachineEvent(event);
  expect(sanitizeMachineEvent(once)).toEqual(once);
  if (once.type !== 'userPrompt') throw new Error('unexpected event type');
  const block = once.blocks[0] as { data: string; _meta?: Record<string, unknown> };
  expect(block.data).toBe('');
  expect(block._meta).toMatchObject({ 'devin-pocket/redactedPayloadLength': 8 });
});
