import type { SessionPlan } from '@shared/protocol';
import { Check, ChevronDown, Circle, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useT } from '@/i18n';
import { Markdown } from '@/lib/markdown';

export function PlanPanel({ plans }: { plans: SessionPlan[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const visible = plans.filter((p) => (p.kind === 'items' ? p.entries.length : p.content.trim()));
  if (!visible.length) return null;
  const entries = visible.flatMap((p) => (p.kind === 'items' ? p.entries : []));
  const done = entries.filter((e) => e.status === 'completed').length;
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="border-t bg-card">
      <CollapsibleTrigger className="safe-x flex min-h-10 w-full items-center gap-2 px-4 text-sm font-medium">
        {entries.length ? t('plan.title', { done, total: entries.length }) : t('plan.markdown')}
        <ChevronDown
          className={`size-4 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="safe-x max-h-[30dvh] divide-y overflow-y-auto px-4 pb-2">
        {visible.map((plan) =>
          plan.kind === 'markdown' ? (
            <Markdown
              key={`plan:${plan.id}`}
              text={plan.content}
              className="break-words py-1 text-sm"
            />
          ) : (
            <ul key={plan.id === null ? 'legacy' : `plan:${plan.id}`}>
              {plan.entries.map((e, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: ACP plan entries are ordered and have no ID
                <li key={i} className="flex items-start gap-2 py-1 text-sm">
                  <PlanIcon status={e.status} />
                  <span
                    className={`min-w-0 break-words ${e.status === 'completed' ? 'text-muted-foreground line-through' : ''}`}
                  >
                    {e.content}
                  </span>
                </li>
              ))}
            </ul>
          ),
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

function PlanIcon({ status }: { status: string }) {
  if (status === 'completed') return <Check className="mt-0.5 size-4 shrink-0 text-success" />;
  if (status === 'in_progress')
    return <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-info" />;
  return <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />;
}
