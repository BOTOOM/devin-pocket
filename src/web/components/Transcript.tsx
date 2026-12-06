import type {
  ContentBlock,
  ConversationStep,
  SessionState,
  StepAction,
  TranscriptItem,
} from '@shared/protocol';
import {
  ArrowDown,
  Bot,
  ChevronRight,
  Copy,
  GitFork,
  Loader2,
  RotateCcw,
  Wrench,
} from 'lucide-react';
import {
  Fragment,
  memo,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { toast } from 'sonner';
import { PlanPanel } from '@/components/PlanPanel';
import { ToolCard } from '@/components/ToolCard';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useT } from '@/i18n';
import { Markdown } from '@/lib/markdown';
import { visibleSegments, type WorkItem } from '@/lib/work-groups';
import { send } from '@/lib/ws';
import { useStore } from '@/store';

const PAGE = 60;

export function Transcript({
  state,
  scroller,
  stepPicker,
  stepPending,
  onStepAction,
}: {
  state: SessionState;
  scroller: RefObject<HTMLDivElement | null>;
  stepPicker: boolean;
  stepPending: boolean;
  onStepAction: (action: StepAction, step: ConversationStep) => void;
}) {
  const t = useT();
  const showThoughts = useStore((s) => s.prefs.showThoughts);
  const [follow, setFollow] = useState(true);
  const [limit, setLimit] = useState(PAGE);
  const [stepLookup, setStepLookup] = useState<{
    items: SessionState['items'];
    matches: Map<string, ConversationStep>;
  }>();
  const anchorRef = useRef<{ height: number; top: number } | null>(null);
  const hiddenRef = useRef(0);

  const items = state.items;
  const hidden = Math.max(0, items.length - limit);
  hiddenRef.current = hidden;
  const itemsLenRef = useRef(items.length);
  itemsLenRef.current = items.length;
  const segments = visibleSegments(items, limit);
  const lastSegment = segments.at(-1);
  const working = state.turn === 'working' || state.turn === 'awaitingPermission';
  const stepBusy = state.turn !== 'idle' || state.aside?.status === 'working' || stepPending;
  const hasMessageIds = items.some((item) => item.kind === 'user' && item.userMessageId);
  const { sessionId } = state;

  useEffect(() => {
    if (!stepPicker || stepBusy || !hasMessageIds) return;
    let active = true;
    send({ type: 'steps.list', sessionId })
      .then((result) => {
        if (!active) return;
        const matches = new Map<string, ConversationStep>();
        const seen = new Set<string>();
        for (const step of result as ConversationStep[]) {
          if (!step.userMessageId) continue;
          if (seen.has(step.userMessageId)) matches.delete(step.userMessageId);
          else matches.set(step.userMessageId, step);
          seen.add(step.userMessageId);
        }
        setStepLookup({ items, matches });
      })
      .catch(() => {
        if (active) setStepLookup(undefined);
      });
    return () => {
      active = false;
    };
  }, [stepPicker, stepBusy, hasMessageIds, sessionId, items]);
  const messageSteps =
    stepPicker && (stepBusy || stepLookup?.items === items) ? stepLookup?.matches : undefined;

  const expand = () => {
    const el = scroller.current;
    if (el) anchorRef.current = { height: el.scrollHeight, top: el.scrollTop };
    // itemsLenRef: the mount-once scroll listener captures this expand, so it
    // must read the current length, not the one from the first render.
    setLimit((l) => Math.min(l + PAGE, itemsLenRef.current));
  };

  // Keep the viewport anchored when prepending older items.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when limit changes
  useLayoutEffect(() => {
    const el = scroller.current;
    const a = anchorRef.current;
    if (el && a) {
      anchorRef.current = null;
      el.scrollTop = el.scrollHeight - a.height + a.top;
    }
  }, [limit]);

  // Auto-scroll tail-follow; pause when the user scrolls up.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll on every new/updated item
  useEffect(() => {
    const el = scroller.current;
    if (follow && el) el.scrollTop = el.scrollHeight;
  }, [follow, items]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: expand reads refs only; mount once
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onScroll = () => {
      setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
      if (el.scrollTop < 160 && hiddenRef.current > 0) expand();
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <div className="relative px-3 py-4">
      <div className="space-y-3">
        {hidden > 0 && (
          <div className="flex justify-center">
            <Button variant="outline" size="sm" onClick={expand}>
              {t('chat.loadEarlier', { n: Math.min(hidden, PAGE) })}
            </Button>
          </div>
        )}
        {segments.map((segment) =>
          segment.type === 'item' ? (
            <Item
              key={segment.item.id}
              item={segment.item}
              sessionId={sessionId}
              step={
                segment.item.kind === 'user' && segment.item.userMessageId
                  ? messageSteps?.get(segment.item.userMessageId)
                  : undefined
              }
              stepBusy={stepBusy}
              onStepAction={onStepAction}
            />
          ) : (
            <WorkingSection
              key={segment.key}
              items={segment.items}
              active={working && segment === lastSegment}
              showThoughts={showThoughts}
              cwd={state.cwd}
            />
          ),
        )}
        {working && lastSegment?.type !== 'work' && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            {t('chat.working')}
          </div>
        )}
      </div>
      {!follow && (
        <Button
          size="sm"
          className="sticky bottom-3 left-1/2 -translate-x-1/2 rounded-full shadow-md"
          onClick={() => {
            setFollow(true);
            const el = scroller.current;
            if (el) el.scrollTop = el.scrollHeight;
          }}
        >
          <ArrowDown className="size-4" /> {t('chat.newMessages')}
        </Button>
      )}
    </div>
  );
}

function WorkingSection({
  items,
  active,
  showThoughts,
  cwd,
}: {
  items: WorkItem[];
  active: boolean;
  showThoughts: boolean;
  cwd: string;
}) {
  const t = useT();
  const [manualOpen, setManualOpen] = useState<boolean>();
  const open =
    manualOpen ?? (active || (showThoughts && items.some((it) => it.kind === 'thought')));
  return (
    <Collapsible open={open} onOpenChange={setManualOpen} className="space-y-1.5">
      <CollapsibleTrigger
        data-testid="working-section"
        className="flex min-h-11 w-full items-center gap-2 text-left text-sm text-muted-foreground"
      >
        {active ? (
          <Loader2 className="size-4 shrink-0 animate-spin" />
        ) : (
          <Wrench className="size-4 shrink-0" />
        )}
        <span className="flex-1 font-medium">{active ? t('work.active') : t('work.done')}</span>
        <ChevronRight
          className={`size-4 shrink-0 transition-transform ${open ? 'rotate-90' : ''}`}
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-2.5 border-l-2 border-muted-foreground/20 pl-3">
        {items.map((item) =>
          item.kind === 'thought' ? (
            <ThoughtItem key={item.id} item={item} showThoughts={showThoughts} />
          ) : (
            <ToolCard key={item.id} item={item} cwd={cwd} />
          ),
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

function ThoughtItem({
  item,
  showThoughts,
}: {
  item: Extract<TranscriptItem, { kind: 'thought' }>;
  showThoughts: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(showThoughts);
  useEffect(() => {
    setOpen(showThoughts);
  }, [showThoughts]);
  if (!item.text.trim()) return null;
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="flex min-h-11 items-center gap-2 text-sm text-muted-foreground">
        <ChevronRight className="size-4 transition-transform [[data-state=open]>&]:rotate-90" />
        <span className={item.streaming ? 'animate-pulse' : ''}>
          {item.streaming ? t('chat.thinking') : t('chat.thoughtDone')}
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent className="border-l-2 border-muted-foreground/30 pl-3 text-sm italic text-muted-foreground">
        <Markdown text={item.text} />
      </CollapsibleContent>
    </Collapsible>
  );
}

const Item = memo(function Item({
  item,
  sessionId,
  step,
  stepBusy = false,
  onStepAction,
}: {
  item: Exclude<TranscriptItem, WorkItem>;
  sessionId: string;
  step?: ConversationStep;
  stepBusy?: boolean;
  onStepAction?: (action: StepAction, step: ConversationStep) => void;
}) {
  switch (item.kind) {
    case 'user':
      return (
        <div
          data-testid="user-message"
          className="group ml-auto flex max-w-[85%] flex-col items-end"
        >
          <div className="w-full rounded-2xl rounded-br-md bg-primary px-3.5 py-2.5 text-primary-foreground">
            {item.blocks.map((b, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: blocks are an ordered message
              <UserBlock key={i} block={b} />
            ))}
          </div>
          <MessageActions
            blocks={item.blocks}
            step={step}
            stepBusy={stepBusy}
            onStepAction={onStepAction}
          />
        </div>
      );
    case 'agent':
      return (
        <div className="prose max-w-none text-[15px] leading-relaxed">
          <Markdown text={item.text} />
        </div>
      );
    case 'subagent':
      return <SubagentCard item={item} />;
    case 'sessionMessage':
      return <SessionMessageItem item={item} sessionId={sessionId} />;
    case 'system':
      return (
        <div
          className={`text-center text-xs ${
            item.level === 'error'
              ? 'text-destructive'
              : item.level === 'warn'
                ? 'text-warning'
                : 'text-muted-foreground'
          }`}
        >
          {item.text}
        </div>
      );
  }
});

function copyableMessageText(blocks: ContentBlock[]): string {
  const parts: string[] = [];
  let text = '';
  for (const block of blocks) {
    if (block.type === 'text') {
      text += block.text;
    } else {
      if (text) parts.push(text);
      text = '';
      if (block.type === 'resource_link') parts.push(`@${block.name ?? block.uri}`);
      if (block.type === 'resource' && 'text' in block.resource) parts.push(block.resource.text);
    }
  }
  if (text) parts.push(text);
  return parts.join('\n');
}

function MessageActions({
  blocks,
  step,
  stepBusy,
  onStepAction,
}: {
  blocks: ContentBlock[];
  step?: ConversationStep;
  stepBusy: boolean;
  onStepAction?: (action: StepAction, step: ConversationStep) => void;
}) {
  const t = useT();
  const value = copyableMessageText(blocks);
  const canCopy = value.trim().length > 0;
  if (!canCopy && (!onStepAction || !(step?.fork || step?.revert))) return null;

  const copy = async () => {
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(value);
      else {
        const input = document.createElement('textarea');
        input.value = value;
        input.readOnly = true;
        input.style.position = 'fixed';
        input.style.opacity = '0';
        const focused = document.activeElement;
        document.body.append(input);
        try {
          input.select();
          if (!document.execCommand('copy')) throw new Error('copy failed');
        } finally {
          input.remove();
          if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
        }
      }
      toast.success(t('common.copied'));
    } catch {
      toast.error(t('chat.copyMessageError'));
    }
  };
  const style = 'size-7 rounded-sm [@media(pointer:coarse)]:w-9';
  return (
    <div className="flex text-muted-foreground opacity-70 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 group-active:opacity-100">
      {canCopy && (
        <Button
          variant="ghost"
          size="icon"
          className={style}
          aria-label={t('chat.copyMessage')}
          title={t('chat.copyMessage')}
          onClick={() => void copy()}
        >
          <Copy className="size-3.5" aria-hidden="true" />
        </Button>
      )}
      {step &&
        onStepAction &&
        (['fork', 'revert'] as const)
          .filter((action) => step[action])
          .map((action) => {
            const label = t(action === 'fork' ? 'chat.forkMessage' : 'chat.revertMessage');
            const Icon = action === 'fork' ? GitFork : RotateCcw;
            return (
              <Button
                key={action}
                variant="ghost"
                size="icon"
                className={style}
                aria-label={label}
                title={label}
                disabled={stepBusy}
                onClick={() => onStepAction(action, step)}
              >
                <Icon className="size-3.5" aria-hidden="true" />
              </Button>
            );
          })}
    </div>
  );
}

function SubagentCard({ item }: { item: Extract<TranscriptItem, { kind: 'subagent' }> }) {
  const t = useT();
  const showThoughts = useStore((s) => s.prefs.showThoughts);
  const { child, activity } = item;
  const status =
    activity?.state === 'running'
      ? t('subagent.running')
      : activity?.state === 'requires_action'
        ? t('subagent.requiresAction')
        : activity?.state === 'idle'
          ? activity.stopReason === 'end_turn'
            ? t('subagent.completed')
            : activity.stopReason === 'error'
              ? t('subagent.failed')
              : activity.stopReason === 'cancelled'
                ? t('subagent.cancelled')
                : t('subagent.idle')
          : t('subagent.unknown');
  return (
    <Collapsible className="min-w-0 rounded-xl border bg-card">
      <CollapsibleTrigger className="flex min-h-11 w-full items-start gap-2 px-3 py-2 text-left text-sm">
        {activity?.state === 'running' ? (
          <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-info" />
        ) : (
          <Bot className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        )}
        <span className="min-w-0 flex-1">
          <span className="block break-words font-medium">
            {item.title || child.title || t('subagent.title')}
          </span>
          <span className="block text-xs text-muted-foreground">{status}</span>
        </span>
        <ChevronRight className="mt-0.5 size-4 shrink-0 transition-transform [[data-state=open]>&]:rotate-90" />
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-2 border-t p-3 text-sm">
        {item.description && (
          <p className="break-words text-muted-foreground">{item.description}</p>
        )}
        {child.plans.length > 0 && <PlanPanel plans={child.plans} />}
        {child.items.map((entry) =>
          entry.kind === 'tool' ? (
            <ToolCard key={entry.id} item={entry} cwd={child.cwd} />
          ) : entry.kind === 'thought' ? (
            <ThoughtItem key={entry.id} item={entry} showThoughts={showThoughts} />
          ) : (
            <Item key={entry.id} item={entry} sessionId={child.sessionId} />
          ),
        )}
        {!child.items.length && !child.plans.length && !item.description && (
          <p className="text-muted-foreground">{t('subagent.noUpdates')}</p>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

function SessionMessageItem({
  item,
  sessionId,
}: {
  item: Extract<TranscriptItem, { kind: 'sessionMessage' }>;
  sessionId: string;
}) {
  const t = useT();
  if (!item.blocks.length) return null;
  return (
    <div className="min-w-0 break-words rounded-lg bg-muted/60 px-3 py-2">
      <p className="mb-1 text-xs font-medium text-muted-foreground">
        {item.senderSessionId === sessionId
          ? t('subagent.sent')
          : item.recipientSessionId === sessionId
            ? t('subagent.received')
            : t('subagent.message')}
      </p>
      {item.blocks.map((block, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: content blocks are ordered and have no ID
        <Fragment key={i}>
          {block.type === 'text' ? <Markdown text={block.text} /> : <UserBlock block={block} />}
        </Fragment>
      ))}
    </div>
  );
}

function UserBlock({ block }: { block: ContentBlock }) {
  if (block.type === 'text') return <p className="whitespace-pre-wrap">{block.text}</p>;
  if (block.type === 'image')
    return (
      <img
        src={`data:${block.mimeType};base64,${block.data}`}
        alt=""
        className="mt-1 max-h-48 rounded-lg"
      />
    );
  if (block.type === 'resource_link')
    return (
      <span className="mr-1 inline-flex items-center rounded-md bg-primary-foreground/15 px-2 py-0.5 text-xs">
        @{block.name ?? block.uri}
      </span>
    );
  if (block.type === 'resource' && 'text' in block.resource)
    return <p className="whitespace-pre-wrap">{String(block.resource.text).slice(0, 4000)}</p>;
  return null;
}
