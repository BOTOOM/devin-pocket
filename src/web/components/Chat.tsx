import type { ConversationStep, RevertPreview, SessionState, StepAction } from '@shared/protocol';
import {
  Loader2,
  Lock,
  LockOpen,
  Menu,
  MessageCircleQuestion,
  MoreVertical,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Composer } from '@/components/Composer';
import { ElicitationSheet } from '@/components/ElicitationSheet';
import { SessionList } from '@/components/Home';
import { PermissionSheet } from '@/components/PermissionSheet';
import { PlanControl, PlanPanel } from '@/components/PlanPanel';
import { RenameDialog } from '@/components/RenameDialog';
import { StepPickerSheet } from '@/components/StepPickerSheet';
import { Transcript } from '@/components/Transcript';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { useT } from '@/i18n';
import { clearDraft } from '@/lib/drafts';
import { baseName } from '@/lib/format';
import { Markdown } from '@/lib/markdown';
import { navigate } from '@/lib/router';
import { useDesktop } from '@/lib/use-desktop';
import { send } from '@/lib/ws';
import { setViewingSession, useStore } from '@/store';

function sessionWithRequest<K extends 'permission' | 'elicitation'>(
  state: SessionState | undefined,
  kind: K,
  subagent?: string,
): { sessionId: string; request: NonNullable<SessionState[K]>; subagent?: string } | undefined {
  if (!state) return;
  const request = state[kind];
  if (request) return { sessionId: state.sessionId, request, subagent };
  for (const item of state.items) {
    if (item.kind !== 'subagent') continue;
    const found = sessionWithRequest(item.child, kind, item.title ?? item.child.title ?? '');
    if (found) return found;
  }
}

export function ChatScreen({ sessionId }: { sessionId: string }) {
  const t = useT();
  const state = useStore((s) => s.open.get(sessionId));
  const permission = sessionWithRequest(state, 'permission');
  const elicitation = sessionWithRequest(state, 'elicitation');
  const plans =
    state?.plans.filter((p) => (p.kind === 'items' ? p.entries.length : p.content.trim())) ?? [];
  const planEntries = plans.flatMap((p) => (p.kind === 'items' ? p.entries : []));
  const planLabel = planEntries.length
    ? t('plan.title', {
        done: planEntries.filter((e) => e.status === 'completed').length,
        total: planEntries.length,
      })
    : t('plan.markdown');
  const summary = useStore((s) => s.sessions.find((x) => x.sessionId === sessionId));
  const hydrated = useStore((s) => s.hydrated);
  const agent = useStore((s) => s.agent);
  const agentInfo = useStore((s) => s.agentInfo);
  // /btw needs side-chain support; the real agent doesn't list it in commands.
  const btwOk = state?.commands.some((c) => c.name === 'btw') || agentInfo?.caps.chains === true;
  const [renameOpen, setRenameOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const desktop = useDesktop();
  const [desktopPlanOpen, setDesktopPlanOpen] = useState(true);
  const [mobilePlanOpen, setMobilePlanOpen] = useState(false);
  const planTriggerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (desktop) setMobilePlanOpen(false);
  }, [desktop]);
  useEffect(() => {
    if (plans.length === 0) setMobilePlanOpen(false);
  }, [plans.length]);
  const canForceClose = useStore((s) => s.agentInfo?.caps.forceClose === true);
  const [delOpen, setDelOpen] = useState(false);
  const [asideOpen, setAsideOpen] = useState(false);
  const [asideQuestion, setAsideQuestion] = useState('');
  const [stepAction, setStepAction] = useState<StepAction | null>(null);
  const [directRevert, setDirectRevert] = useState<{
    step: ConversationStep;
    preview: Promise<RevertPreview>;
  }>();
  const [forking, setForking] = useState(false);
  const stepPicker =
    agent.phase === 'ready' && agentInfo?.caps.stepPicker && state && !state.loading;

  const scrollRef = useRef<HTMLDivElement>(null);

  const actOnMessage = async (action: StepAction, step: ConversationStep) => {
    if (action === 'revert') {
      const preview = send({
        type: 'steps.preview',
        sessionId,
        stepId: step.id,
      }) as Promise<RevertPreview>;
      void preview.catch(() => {});
      setDirectRevert({ step, preview });
      return;
    }
    setForking(true);
    try {
      const { sessionId: forkId } = (await send({
        type: 'steps.fork',
        sessionId,
        stepId: step.id,
      })) as { sessionId: string };
      navigate({ name: 'chat', sessionId: forkId });
    } catch (e) {
      toast.error(`${t('steps.error')} ${(e as Error).message}`);
    } finally {
      setForking(false);
    }
  };

  // Open the session if the server has it listed but not loaded (e.g. deep link).
  const openSent = useRef<string | null>(null);
  useEffect(() => {
    if (hydrated && !state && summary && !summary.locked && openSent.current !== sessionId) {
      openSent.current = sessionId;
      send({ type: 'session.open', sessionId, cwd: summary.cwd }).catch((e) => {
        if (openSent.current === sessionId) openSent.current = null;
        // surface open failures (e.g. session_locked discovered at open time)
        // — otherwise the user stares at skeletons with no explanation
        void import('sonner').then(({ toast }) => toast.error((e as Error).message));
      });
    }
  }, [hydrated, state, summary, sessionId]);

  useEffect(() => {
    setViewingSession(sessionId);
    return () => setViewingSession(undefined);
  }, [sessionId]);

  useEffect(() => {
    if (state?.aside?.status === 'working') setAsideOpen(true);
  }, [state?.aside?.status]);

  const title = state?.title || summary?.title || t('session.untitled');
  const cwd = state?.cwd ?? summary?.cwd ?? '';

  const askAside = async () => {
    const question = asideQuestion.trim();
    if (!question || state?.aside?.status === 'working') return;
    try {
      await send({ type: 'aside.ask', sessionId, question });
      setAsideQuestion('');
    } catch (e) {
      void import('sonner').then(({ toast }) => toast.error((e as Error).message));
    }
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="pane-chat safe-top safe-x flex items-center gap-1 border-b px-4 py-2">
          {/* Desktop keeps the session sidebar on screen; phones open it as a panel. */}
          {!desktop && (
            <Button
              variant="ghost"
              size="icon"
              data-testid="session-panel-trigger"
              aria-label={t('nav.openPanel')}
              aria-haspopup="dialog"
              onClick={() => setPanelOpen(true)}
            >
              <Menu className="size-5" />
            </Button>
          )}
          <div className="min-w-0 flex-1 px-2 py-1">
            <div className="truncate font-semibold">{title}</div>
            <div
              data-testid="session-folder"
              title={cwd}
              className="truncate text-xs text-muted-foreground"
            >
              {baseName(cwd) || cwd}
            </div>
          </div>
          {btwOk && (
            <Button
              variant={asideOpen ? 'secondary' : 'ghost'}
              size="icon"
              aria-label={t('aside.title')}
              onClick={() => setAsideOpen((v) => !v)}
            >
              <MessageCircleQuestion className="size-5" />
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="menu">
                <MoreVertical className="size-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => setRenameOpen(true)}>
                {t('common.rename')}
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => navigator.clipboard.writeText(sessionId).catch(() => {})}
              >
                {t('session.copyId')}
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  send({ type: 'session.close', sessionId }).catch(() => {});
                  navigate('home');
                }}
              >
                {t('chat.closeSession')}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => window.open('/api/report', '_blank')}>
                {t('chat.shareReport')}
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onClick={() => setDelOpen(true)}>
                {t('chat.deleteSession')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>

        <div
          ref={scrollRef}
          data-testid="chat-transcript"
          className="min-h-0 flex-1 overflow-y-auto"
        >
          <div className="pane-chat flex min-h-full flex-col">
            {summary?.locked && !state ? (
              <div
                data-testid="session-locked"
                className="flex flex-col items-center gap-3 px-6 py-12 text-center text-sm text-muted-foreground"
              >
                <Lock className="size-6" />
                <p className="max-w-xs">{t('chat.lockedBody')}</p>
                {canForceClose && (
                  <Button
                    variant="outline"
                    className="gap-2"
                    onClick={async () => {
                      try {
                        await send({ type: 'session.forceClose', sessionId });
                        void import('sonner').then(({ toast }) =>
                          toast.success(t('home.unlockDone')),
                        );
                      } catch (e) {
                        void import('sonner').then(({ toast }) =>
                          toast.error((e as Error).message),
                        );
                      }
                    }}
                  >
                    <LockOpen className="size-4" />
                    {t('home.unlock')}
                  </Button>
                )}
              </div>
            ) : !state ? (
              <div className="space-y-3 p-4">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-16 w-full" />
                ))}
              </div>
            ) : state.loading ? (
              <div className="space-y-3 p-4">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-16 w-full" />
                ))}
              </div>
            ) : state.items.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-1.5 p-8 text-center">
                <div className="text-sm font-medium text-muted-foreground">
                  {baseName(cwd) || cwd}
                  {state.currentMode ? ` · ${state.currentMode}` : ''}
                </div>
                <p className="text-sm text-muted-foreground">{t('chat.emptyHint')}</p>
              </div>
            ) : (
              <Transcript
                key={sessionId}
                state={state}
                scroller={scrollRef}
                stepPicker={Boolean(stepPicker)}
                stepPending={forking}
                onStepAction={actOnMessage}
              />
            )}
          </div>
        </div>

        {state && btwOk && asideOpen && (
          <section
            className="pane-chat safe-x max-h-[42dvh] space-y-2 overflow-y-auto border-t bg-card px-4 py-2"
            aria-label={t('aside.title')}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold">{t('aside.title')}</span>
              <Button
                variant="ghost"
                size="icon"
                className="size-9"
                aria-label={t('common.close')}
                onClick={() => setAsideOpen(false)}
              >
                <X className="size-4" />
              </Button>
            </div>
            {state.aside && (
              <div className="space-y-2 rounded-lg border bg-background p-2 text-sm">
                <p className="break-words font-medium">{state.aside.question}</p>
                {state.aside.answer && <Markdown text={state.aside.answer} />}
                {state.aside.status === 'working' && (
                  <p className="flex items-center gap-2 text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" />
                    {t('aside.working')}
                  </p>
                )}
                {state.aside.error && <p className="text-destructive">{state.aside.error}</p>}
                {state.aside.status === 'done' && !state.aside.answer && (
                  <p className="text-muted-foreground">{t('aside.empty')}</p>
                )}
              </div>
            )}
            <div className="flex items-end gap-2">
              <textarea
                value={asideQuestion}
                onChange={(e) => setAsideQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void askAside();
                  }
                }}
                aria-label={t('aside.placeholder')}
                placeholder={t('aside.placeholder')}
                rows={2}
                className="min-w-0 flex-1 resize-none rounded-lg border bg-background px-3 py-2 text-sm"
              />
              <Button
                size="sm"
                className="min-h-11 shrink-0"
                disabled={
                  agent.phase !== 'ready' ||
                  state.aside?.status === 'working' ||
                  !asideQuestion.trim()
                }
                onClick={() => void askAside()}
              >
                {t('aside.ask')}
              </Button>
            </div>
          </section>
        )}

        {summary?.locked && !state ? (
          <div className="pane-chat safe-bottom border-t bg-muted px-4 py-3 text-center text-sm text-muted-foreground">
            {t('chat.locked')}
          </div>
        ) : (
          <Composer
            sessionId={sessionId}
            state={state}
            agentReady={agent.phase === 'ready'}
            onStepAction={stepPicker ? setStepAction : undefined}
            planControl={
              plans.length > 0 ? (
                <PlanControl
                  plans={plans}
                  buttonRef={planTriggerRef}
                  open={desktop ? desktopPlanOpen : mobilePlanOpen}
                  onClick={() =>
                    desktop ? setDesktopPlanOpen((v) => !v) : setMobilePlanOpen(true)
                  }
                />
              ) : undefined
            }
          />
        )}

        {!desktop && plans.length > 0 && (
          <Sheet open={mobilePlanOpen} onOpenChange={setMobilePlanOpen}>
            <SheetContent
              side="bottom"
              showCloseButton={false}
              className="safe-bottom max-h-[70dvh] gap-0 p-0"
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                planTriggerRef.current?.focus();
              }}
            >
              <SheetTitle className="sr-only">{t('plan.label')}</SheetTitle>
              <SheetDescription className="sr-only">{planLabel}</SheetDescription>
              <PlanPanel
                plans={plans}
                collapsible={false}
                onClose={() => setMobilePlanOpen(false)}
              />
            </SheetContent>
          </Sheet>
        )}

        {permission && <PermissionSheet key={permission.request.requestId} {...permission} />}
        {elicitation && <ElicitationSheet key={elicitation.request.requestId} {...elicitation} />}
        {(stepAction || directRevert) && (
          <StepPickerSheet
            sessionId={sessionId}
            action={stepAction ?? 'revert'}
            directRevert={directRevert}
            onClose={() => {
              setStepAction(null);
              setDirectRevert(undefined);
            }}
          />
        )}

        {!desktop && (
          <Sheet open={panelOpen} onOpenChange={setPanelOpen}>
            <SheetContent
              side="left"
              data-testid="session-panel"
              showCloseButton={false}
              className="w-[88vw] max-w-sm gap-0 p-0"
            >
              <SheetTitle className="sr-only">{t('home.sessions')}</SheetTitle>
              <SheetDescription className="sr-only">{t('nav.openPanel')}</SheetDescription>
              <SessionList currentSessionId={sessionId} onPick={() => setPanelOpen(false)} />
            </SheetContent>
          </Sheet>
        )}
        <RenameDialog
          sessionId={sessionId}
          current={state?.title ?? summary?.title}
          open={renameOpen}
          onOpenChange={setRenameOpen}
        />
        <Dialog open={delOpen} onOpenChange={setDelOpen}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>{t('home.delete.title')}</DialogTitle>
              <DialogDescription>{t('home.delete.body')}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDelOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="destructive"
                onClick={async () => {
                  await send({ type: 'session.delete', sessionId, cwd })
                    .then(() => clearDraft(sessionId))
                    .catch(() => {});
                  navigate('home');
                }}
              >
                {t('common.delete')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
      {desktop && desktopPlanOpen && plans.length > 0 && (
        <aside
          data-testid="plan-sidebar"
          aria-label={t('plan.label')}
          className="flex w-64 shrink-0 flex-col border-l bg-card"
        >
          <PlanPanel
            plans={plans}
            collapsible={false}
            onClose={() => {
              setDesktopPlanOpen(false);
              planTriggerRef.current?.focus();
            }}
          />
        </aside>
      )}
    </div>
  );
}
