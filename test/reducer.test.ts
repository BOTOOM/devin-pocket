import { describe, expect, it } from 'vitest';
import type { PermissionRequest } from '../src/shared/protocol.js';
import { applyEvent, initialSessionState } from '../src/shared/reducer.js';

const at = 1_000;

describe('shared reducer', () => {
  it('replaces and removes just the addressed plan, including a change of kind', () => {
    let s = initialSessionState('s', '/tmp');
    s = applyEvent(s, { type: 'plan', plan: { id: null, kind: 'items', entries: [] } });
    s = applyEvent(s, { type: 'plan', plan: { id: 'a', kind: 'items', entries: [] } });
    s = applyEvent(s, { type: 'plan', plan: { id: 'b', kind: 'markdown', content: 'B' } });
    s = applyEvent(s, { type: 'plan', plan: { id: 'a', kind: 'markdown', content: 'A' } });
    s = applyEvent(s, { type: 'planRemoved', id: 'missing' });
    expect(s.plans).toEqual([
      { id: null, kind: 'items', entries: [] },
      { id: 'a', kind: 'markdown', content: 'A' },
      { id: 'b', kind: 'markdown', content: 'B' },
    ]);
    s = applyEvent(s, { type: 'planRemoved', id: 'a' });
    expect(s.plans.map((p) => p.id)).toEqual([null, 'b']);
    expect(applyEvent(s, { type: 'loading', loading: true }).plans).toEqual([]);
  });

  it('patches a subagent and its messages in place without touching the parent transcript', () => {
    let s = initialSessionState('s', '/tmp');
    s = applyEvent(s, {
      type: 'subagent',
      sessionId: 'child',
      title: 'April',
      description: 'Reviewer',
      activity: { state: 'running' },
    });
    const cardId = s.items[0]?.id;
    s = applyEvent(s, {
      type: 'childEvent',
      path: ['child'],
      event: {
        type: 'sessionMessage',
        messageId: 'm',
        senderSessionId: 's',
        blocks: [{ type: 'text', text: 'Review' }],
      },
    });
    s = applyEvent(s, {
      type: 'childEvent',
      path: ['child'],
      event: { type: 'sessionMessage', messageId: 'm', recipientSessionId: 'child' },
    });
    s = applyEvent(s, { type: 'subagent', sessionId: 'child', description: null, activity: null });
    s = applyEvent(s, {
      type: 'sessionMessage',
      messageId: 'm',
      blocks: [{ type: 'text', text: 'Root message' }],
    });
    expect(s.items).toMatchObject([
      {
        kind: 'subagent',
        id: cardId,
        title: 'April',
        activity: null,
        description: null,
        child: {
          items: [
            {
              kind: 'sessionMessage',
              senderSessionId: 's',
              recipientSessionId: 'child',
              blocks: [{ type: 'text', text: 'Review' }],
            },
          ],
        },
      },
      { kind: 'sessionMessage', blocks: [{ type: 'text', text: 'Root message' }] },
    ]);
    s = applyEvent(s, {
      type: 'childEvent',
      path: ['child'],
      event: { type: 'sessionMessage', messageId: 'm', senderSessionId: null, blocks: null },
    });
    expect(s.items[0]).toMatchObject({
      child: { items: [{ senderSessionId: null, recipientSessionId: 'child', blocks: [] }] },
    });
  });

  it('merges streaming agent chunks and finishes on turn end', () => {
    let s = initialSessionState('s', '/tmp');
    s = applyEvent(s, { type: 'turnStarted' }, at);
    s = applyEvent(s, { type: 'agentChunk', text: 'Hola' }, at + 1);
    s = applyEvent(s, { type: 'agentChunk', text: ' mundo' }, at + 2);
    expect(s.items).toHaveLength(1);
    expect(s.items[0]).toMatchObject({ kind: 'agent', text: 'Hola mundo', streaming: true });
    s = applyEvent(s, { type: 'turnEnded', stopReason: 'end_turn' }, at + 3);
    expect(s.items[0]).toMatchObject({ streaming: false });
    expect(s.turn).toBe('idle');
  });

  it('keeps successive subagent replies separate after confirmed idle', () => {
    let s = initialSessionState('s', '/tmp');
    const activity = (state: string) => {
      s = applyEvent(s, { type: 'subagent', sessionId: 'child', activity: { state } });
    };
    const reply = (text: string) => {
      s = applyEvent(s, {
        type: 'childEvent',
        path: ['child'],
        event: { type: 'agentChunk', text },
      });
    };

    activity('running');
    reply('First ');
    activity('unknown');
    reply('reply');
    activity('idle');
    activity('running');
    reply('Second reply');

    expect(s.items[0]).toMatchObject({
      kind: 'subagent',
      child: {
        items: [
          { kind: 'agent', text: 'First reply', streaming: false },
          { kind: 'agent', text: 'Second reply', streaming: true },
        ],
      },
    });
  });

  it('creates and updates a tool call', () => {
    let s = initialSessionState('s', '/tmp');
    s = applyEvent(s, {
      type: 'toolCall',
      toolCallId: 'tool-1',
      title: 'Run tests',
      toolKind: 'execute',
      status: 'in_progress',
      command: 'npm test',
    });
    s = applyEvent(s, {
      type: 'toolCallUpdate',
      toolCallId: 'tool-1',
      status: 'completed',
      exitCode: 0,
    });
    const tool = s.items[0];
    expect(tool).toMatchObject({
      kind: 'tool',
      toolCallId: 'tool-1',
      status: 'completed',
      exitCode: 0,
    });
  });

  it('deduplicates turn stats', () => {
    let s = initialSessionState('s', '/tmp');
    const stat = { turnRequestId: 'turn-1', input: 1, cached: 2, output: 3, extra: [] };
    s = applyEvent(s, { type: 'turnStats', stat });
    s = applyEvent(s, { type: 'turnStats', stat });
    expect(s.turnStats).toHaveLength(1);
  });

  it('tracks permission requested and resolved', () => {
    let s = initialSessionState('s', '/tmp');
    const request = {
      requestId: 'perm-1',
      toolCallId: 'tool-1',
      title: 'Run command',
      toolKind: 'execute',
      options: [],
      at,
    } as PermissionRequest;
    s = applyEvent(s, { type: 'permissionRequested', request });
    expect(s.turn).toBe('awaitingPermission');
    expect(s.permission?.requestId).toBe('perm-1');
    s = applyEvent(s, { type: 'permissionResolved', requestId: 'perm-1' });
    expect(s.permission).toBeUndefined();
    expect(s.turn).toBe('working');
  });

  it('tracks elicitation requested and resolved, clears on turn end', () => {
    let s = initialSessionState('s', '/tmp');
    const request = {
      requestId: 'elic-1',
      sessionId: 's',
      message: 'Pick one',
      schema: { type: 'object', properties: {} },
      at,
    } as const;
    s = applyEvent(s, { type: 'elicitationRequested', request });
    expect(s.elicitation?.requestId).toBe('elic-1');
    // a stale resolve for another id leaves the pending request alone
    s = applyEvent(s, { type: 'elicitationResolved', requestId: 'other' });
    expect(s.elicitation?.requestId).toBe('elic-1');
    s = applyEvent(s, { type: 'elicitationResolved', requestId: 'elic-1' });
    expect(s.elicitation).toBeUndefined();
    // and a turn end discards any dangling elicitation
    s = applyEvent(s, { type: 'elicitationRequested', request });
    s = applyEvent(s, { type: 'turnEnded', stopReason: 'end_turn' }, at + 1);
    expect(s.elicitation).toBeUndefined();
  });
});
