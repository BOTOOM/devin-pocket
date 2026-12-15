import type { SessionEvent } from '../shared/protocol.js';

const MAX_EVENT_STRING = 20_000;
const TRUNCATED_SUFFIX = /… \[truncated \d+ chars\]$/;

export function truncateMachineString(value: string): string {
  if (value.length <= MAX_EVENT_STRING) return value;
  const suffix = value.match(TRUNCATED_SUFFIX)?.[0];
  if (suffix && value.length - suffix.length === MAX_EVENT_STRING) return value;
  return `${value.slice(0, MAX_EVENT_STRING)}… [truncated ${value.length - MAX_EVENT_STRING} chars]`;
}

function sanitizeMachineValue(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return truncateMachineString(value);
  if (Array.isArray(value)) return value.map((item) => sanitizeMachineValue(item, depth + 1));
  if (!value || typeof value !== 'object') return value;
  if (depth > 10) return '[truncated]';
  const source = value as Record<string, unknown>;
  const copy: Record<string, unknown> = {};
  let redactedBytes = 0;
  for (const [key, entry] of Object.entries(source)) {
    const mediaData = key === 'data' && (source.type === 'image' || source.type === 'audio');
    const resourceBlob = key === 'blob' && typeof source.uri === 'string';
    if ((mediaData || resourceBlob) && typeof entry === 'string') {
      redactedBytes += entry.length;
      copy[key] = '';
    } else {
      copy[key] = sanitizeMachineValue(entry, depth + 1);
    }
  }
  if (redactedBytes) {
    const meta =
      copy._meta && typeof copy._meta === 'object' ? (copy._meta as Record<string, unknown>) : {};
    copy._meta = {
      ...meta,
      'devin-pocket/redactedPayload': true,
      'devin-pocket/redactedPayloadLength': redactedBytes,
    };
  }
  return copy;
}

/** Bounded copy retained in the machine event log; live UI events keep full payloads. */
export function sanitizeMachineEvent(event: SessionEvent): SessionEvent {
  return sanitizeMachineValue(event) as SessionEvent;
}
