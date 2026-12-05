import { describe, expect, it } from 'vitest';
import type { TranscriptItem } from '../src/shared/protocol.js';
import { groupWorkItems, visibleSegments } from '../src/web/lib/work-groups.js';

const user: TranscriptItem = {
  kind: 'user',
  id: 'user',
  at: 1,
  blocks: [{ type: 'text', text: 'Check the workspace' }],
};
const thought: TranscriptItem = {
  kind: 'thought',
  id: 'thought',
  at: 2,
  text: 'Thinking',
  streaming: false,
};
const agent: TranscriptItem = {
  kind: 'agent',
  id: 'agent',
  at: 3,
  text: 'Answer',
  streaming: false,
};
const tool = (id: string, status = 'completed'): TranscriptItem => ({
  kind: 'tool',
  id,
  at: 4,
  toolCallId: id,
  toolKind: 'edit',
  title: 'Edit file',
  status,
  locations: [],
  content: [],
});
const error: TranscriptItem = {
  kind: 'system',
  id: 'error',
  at: 5,
  text: 'Prompt failed',
  level: 'error',
};

describe('groupWorkItems', () => {
  it('groups adjacent work, keeping messages and system notices outside', () => {
    const edit = tool('edit');
    const failed = tool('failed', 'failed');
    expect(groupWorkItems([user, thought, edit, agent, failed, error, thought])).toEqual([
      { type: 'item', item: user },
      { type: 'work', key: 'thought', items: [thought, edit] },
      { type: 'item', item: agent },
      { type: 'work', key: 'failed', items: [failed] },
      { type: 'item', item: error },
      { type: 'work', key: 'thought', items: [thought] },
    ]);
  });

  it('returns no sections for empty history or text-only messages', () => {
    expect(groupWorkItems([])).toEqual([]);
    expect(groupWorkItems([user, agent])).toEqual([
      { type: 'item', item: user },
      { type: 'item', item: agent },
    ]);
  });
});

describe('visibleSegments', () => {
  it('keeps the work section key when earlier items are revealed inside it', () => {
    const first = tool('first');
    const last = tool('last');
    const items = [user, thought, first, last, agent];
    expect(visibleSegments(items, 2)).toEqual([
      { type: 'work', key: 'thought', items: [last] },
      { type: 'item', item: agent },
    ]);
    expect(visibleSegments(items, 4)).toEqual([
      { type: 'work', key: 'thought', items: [thought, first, last] },
      { type: 'item', item: agent },
    ]);
  });

  it('keeps intact sections and supports an empty window', () => {
    const items = [user, thought, agent, tool('later')];
    expect(visibleSegments(items, 10)).toEqual(groupWorkItems(items));
    expect(visibleSegments(items, 2)).toEqual(groupWorkItems(items.slice(-2)));
    expect(visibleSegments(items, 0)).toEqual([]);
  });
});
