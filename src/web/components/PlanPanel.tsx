import type { PlanEntry } from '@shared/protocol';
import { Check, ChevronDown, Circle, ListChecks, Loader2, X } from 'lucide-react';
import type { Ref } from 'react';
import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';

export function PlanControl({
  plan,
  open,
  onClick,
  buttonRef,
}: {
  plan: PlanEntry[];
  open: boolean;
  onClick: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
}) {
  const t = useT();
  const done = plan.filter((e) => e.status === 'completed').length;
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
      {t('plan.title', { done, total: plan.length })}
      <ChevronDown className={`size-3 transition-transform ${open ? 'rotate-180' : ''}`} />
    </button>
  );
}

export function PlanPanel({ plan, onClose }: { plan: PlanEntry[]; onClose?: () => void }) {
  const t = useT();
  const done = plan.filter((e) => e.status === 'completed').length;
  return (
    <section aria-label={t('plan.label')} className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b px-4 py-2">
        <ListChecks className="size-4 shrink-0 text-muted-foreground" />
        <h2 className="min-w-0 flex-1 text-sm font-semibold">
          {t('plan.title', { done, total: plan.length })}
        </h2>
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
      <ol className="min-h-0 space-y-3 overflow-y-auto p-4">
        {plan.map((e, i) => (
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
    </section>
  );
}

function PlanIcon({ status }: { status: string }) {
  if (status === 'completed') return <Check className="mt-0.5 size-4 shrink-0 text-success" />;
  if (status === 'in_progress')
    return <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-info" />;
  return <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />;
}
