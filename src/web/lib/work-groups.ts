import type { TranscriptItem } from '../../shared/protocol.js';

export type WorkItem = Extract<TranscriptItem, { kind: 'thought' | 'tool' }>;

type TranscriptSegment =
  | { type: 'item'; item: Exclude<TranscriptItem, WorkItem> }
  | { type: 'work'; key: string; items: WorkItem[] };

function isWorkItem(item: TranscriptItem): item is WorkItem {
  return item.kind === 'thought' || item.kind === 'tool';
}

export function groupWorkItems(items: TranscriptItem[]): TranscriptSegment[] {
  const segments: TranscriptSegment[] = [];
  for (const item of items) {
    const previous = segments.at(-1);
    if (!isWorkItem(item)) segments.push({ type: 'item', item });
    else if (previous?.type === 'work') previous.items.push(item);
    else segments.push({ type: 'work', key: item.id, items: [item] });
  }
  return segments;
}

export function visibleSegments(items: TranscriptItem[], limit: number): TranscriptSegment[] {
  const start = Math.max(0, items.length - limit);
  const boundary = items[start];
  let runStart = start;
  if (boundary && isWorkItem(boundary)) {
    // Find the full run's key so prepending history doesn't reset its disclosure.
    while (runStart > 0) {
      const previous = items[runStart - 1];
      if (!previous || !isWorkItem(previous)) break;
      runStart--;
    }
  }
  const segments = groupWorkItems(items.slice(runStart));
  const first = segments[0];
  if (first?.type === 'work' && start > runStart) {
    first.items = first.items.slice(start - runStart);
  }
  return segments;
}
