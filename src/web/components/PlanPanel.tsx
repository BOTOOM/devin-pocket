import type { SessionPlan } from '@shared/protocol';
import { Check, ChevronDown, Circle, ListChecks, Loader2, X } from 'lucide-react';
import { type Ref, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useT } from '@/i18n';
import { Markdown } from '@/lib/markdown';

export function PlanControl({
  plans,
  open,
  onClick,
  buttonRef,
}: {
  plans: SessionPlan[];
  open: boolean;
  onClick: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
}) {
  const t = useT();
  const entries = plans.flatMap((p) => (p.kind === 'items' ? p.entries : []));
  const done = entries.filter((e) => e.status === 'completed').length;
  return (
    <button
      type="button"
      data-testid="plan-trigger"
      ref={buttonRef}
      aria-expanded={open}
      onClick={onClick}
      className="flex min-h-11 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent"
    >
      <ListChecks className="size-4" />
      {entries.length ? t('plan.title', { done, total: entries.length }) : t('plan.markdown')}
      <ChevronDown className={`size-3 transition-transform ${open ? 'rotate-180' : ''}`} />
    </button>
  );
}

export function PlanPanel({
  plans,
  onClose,
  collapsible = true,
}: {
  plans: SessionPlan[];
  onClose?: () => void;
  collapsible?: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const visible = plans.filter((p) => (p.kind === 'items' ? p.entries.length : p.content.trim()));
  if (!visible.length) return null;
  const entries = visible.flatMap((p) => (p.kind === 'items' ? p.entries : []));
  const done = entries.filter((e) => e.status === 'completed').length;
  const title = entries.length
    ? t('plan.title', { done, total: entries.length })
    : t('plan.markdown');

  // Subagent cards keep their own plan collapsed; the main plan uses the rail or sheet.
  if (collapsible) {
    return (
      <Collapsible open={open} onOpenChange={setOpen} className="border-t bg-card">
        <CollapsibleTrigger className="safe-x flex min-h-11 w-full items-center gap-2 px-4 text-sm font-medium">
          {title}
          <ChevronDown
            className={`size-4 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </CollapsibleTrigger>
        <CollapsibleContent className="safe-x max-h-[30dvh] space-y-3 overflow-y-auto px-4 pb-2">
          <PlanBody plans={visible} />
        </CollapsibleContent>
      </Collapsible>
    );
  }

  return (
    <section aria-label={t('plan.label')} className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b px-4 py-2">
        <ListChecks className="size-4 shrink-0 text-muted-foreground" />
        <h2 className="min-w-0 flex-1 text-sm font-semibold">{title}</h2>
        {onClose && (
          <Button
            variant="ghost"
            size="icon"
            className="size-11 shrink-0"
            aria-label={t('plan.hide')}
            onClick={onClose}
          >
            <X className="size-4" />
          </Button>
        )}
      </div>
      <div className="min-h-0 space-y-3 overflow-y-auto p-4">
        <PlanBody plans={visible} />
      </div>
    </section>
  );
}

function PlanBody({ plans }: { plans: SessionPlan[] }) {
  return plans.map((plan) =>
    plan.kind === 'markdown' ? (
      <Markdown
        key={`plan:${plan.id}`}
        text={plan.content}
        className="min-w-0 break-words text-sm"
      />
    ) : (
      <ol key={plan.id === null ? 'legacy' : `plan:${plan.id}`} className="space-y-3">
        {plan.entries.map((e, i) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: ACP steps have no IDs and can repeat.
            key={`${i}-${e.content}`}
            aria-current={e.status === 'in_progress' ? 'step' : undefined}
            className="flex items-start gap-2 text-sm"
          >
            <PlanIcon status={e.status} />
            <span
              className={`min-w-0 break-words ${e.status === 'completed' ? 'text-muted-foreground line-through' : ''}`}
            >
              {e.content}
            </span>
          </li>
        ))}
      </ol>
    ),
  );
}

function PlanIcon({ status }: { status: string }) {
  if (status === 'completed') return <Check className="mt-0.5 size-4 shrink-0 text-success" />;
  if (status === 'in_progress')
    return <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-info" />;
  return <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />;
}
