import { estimateCost } from '@shared/cost';
import type { SessionState } from '@shared/protocol';
import { sumTurnStats } from '@shared/reducer';
import { useRef, useState } from 'react';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useT } from '@/i18n';
import { fmtMoney, fmtTokens } from '@/lib/format';
import { useStore } from '@/store';

function usageColor(pct: number): string {
  if (pct < 50) return 'var(--usage-low)';
  if (pct < 75) return 'var(--usage-mid)';
  if (pct < 90) return 'var(--usage-warm)';
  return 'var(--usage-high)';
}

export function UsageBar({ state }: { state: SessionState }) {
  const t = useT();
  const catalog = useStore((s) => s.catalog);
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const usage = state.usage;
  if (!usage) return null;
  const pct = usage.size > 0 ? Math.max(0, Math.min(100, (usage.used / usage.size) * 100)) : null;
  const percentage = pct === null ? '—' : `${pct.toFixed(0)}%`;
  const totals = sumTurnStats(state.turnStats);
  const cost =
    usage.cost ?? (catalog.status === 'ready' ? estimateCost(state.turnStats, catalog) : undefined);

  return (
    <>
      <button
        type="button"
        className="flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-lg px-1 text-muted-foreground hover:bg-accent"
        ref={triggerRef}
        data-chip="usage"
        onClick={() => setOpen(true)}
        aria-label={`${t('usage.title')} · ${t('usage.context')}: ${percentage}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`${fmtTokens(usage.used)} / ${usage.size > 0 ? fmtTokens(usage.size) : '—'}`}
      >
        <svg className="size-6 -rotate-90" viewBox="0 0 36 36" aria-hidden="true">
          <circle cx="18" cy="18" r="14" fill="none" stroke="var(--usage-track)" strokeWidth="3" />
          {pct !== null && (
            <circle
              cx="18"
              cy="18"
              r="14"
              fill="none"
              pathLength="100"
              stroke={usageColor(pct)}
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={`${pct} 100`}
            />
          )}
        </svg>
        <span className="text-[10px] tabular-nums">{percentage}</span>
      </button>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="bottom"
          className="safe-bottom max-h-[70dvh] overflow-y-auto"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            triggerRef.current?.focus();
          }}
        >
          <SheetHeader>
            <SheetTitle>{t('usage.title')}</SheetTitle>
            <SheetDescription className="sr-only">{t('usage.title')}</SheetDescription>
          </SheetHeader>
          <div className="space-y-4 px-4 pb-4">
            <div>
              <div className="mb-1 flex justify-between text-sm">
                <span className="text-muted-foreground">{t('usage.context')}</span>
                <span className="font-medium tabular-nums">{percentage}</span>
              </div>
              <div
                className="h-2 overflow-hidden rounded-full"
                style={{ background: 'var(--usage-track)' }}
              >
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${pct ?? 0}%`,
                    background: pct === null ? 'transparent' : usageColor(pct),
                  }}
                />
              </div>
              <p className="mt-2 text-right text-xs tabular-nums text-muted-foreground">
                {fmtTokens(usage.used)} / {usage.size > 0 ? fmtTokens(usage.size) : '—'}
              </p>
            </div>

            <dl className="grid grid-cols-3 gap-2 text-center">
              {[
                [t('usage.tokensIn'), totals.input],
                [t('usage.tokensOut'), totals.output],
                [t('usage.tokensCached'), totals.cached],
              ].map(([label, v]) => (
                <div key={label as string} className="rounded-lg border p-2">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="font-medium tabular-nums">{fmtTokens(v as number)}</dd>
                </div>
              ))}
            </dl>

            <div className="rounded-lg border p-3">
              <div className="text-2xl font-semibold tabular-nums">
                {cost ? fmtMoney(cost.amount, cost.currency) : t('usage.unavailable')}
              </div>
              <div className="text-xs text-muted-foreground">
                {cost ? (usage.cost ? t('usage.costReported') : t('usage.costEstimated')) : ''}
              </div>
            </div>

            {state.turnStats.length > 0 && (
              <div>
                <h4 className="mb-1 text-sm font-medium">{t('usage.perTurn')}</h4>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted-foreground">
                      <th className="py-1 font-normal">{t('usage.model')}</th>
                      <th className="py-1 text-right font-normal">{t('usage.in')}</th>
                      <th className="py-1 text-right font-normal">{t('usage.cached')}</th>
                      <th className="py-1 text-right font-normal">{t('usage.out')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {state.turnStats.map((s) => (
                      <tr key={s.turnRequestId} className="border-t tabular-nums">
                        <td className="max-w-[40%] truncate py-1.5 pr-2">{s.model ?? '—'}</td>
                        <td className="py-1.5 text-right">{fmtTokens(s.input)}</td>
                        <td className="py-1.5 text-right">{fmtTokens(s.cached)}</td>
                        <td className="py-1.5 text-right">{fmtTokens(s.output)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
