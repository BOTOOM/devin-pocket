import type { ConversationStep, RevertPreview, StepAction } from '@shared/protocol';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { useT } from '@/i18n';
import { navigate } from '@/lib/router';
import { send } from '@/lib/ws';

export function StepPickerSheet({
  sessionId,
  action,
  directRevert,
  onClose,
}: {
  sessionId: string;
  action: StepAction;
  directRevert?: { step: ConversationStep; preview: Promise<RevertPreview> };
  onClose: () => void;
}) {
  const t = useT();
  const [steps, setSteps] = useState<ConversationStep[]>();
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState<{
    step: ConversationStep;
    preview: RevertPreview;
  }>();
  const [issues, setIssues] = useState<string[]>();

  useEffect(() => {
    let active = true;
    const reportError = (e: Error) => {
      if (active) setError(e.message);
    };
    if (directRevert) {
      directRevert.preview
        .then((preview) => {
          if (active) setConfirmation({ step: directRevert.step, preview });
        })
        .catch(reportError);
    } else {
      send({ type: 'steps.list', sessionId })
        .then((result) => {
          if (active) setSteps(result as ConversationStep[]);
        })
        .catch(reportError);
    }
    return () => {
      active = false;
    };
  }, [sessionId, directRevert]);

  const pick = async (step: ConversationStep) => {
    setBusy(true);
    setError('');
    try {
      if (action === 'fork') {
        const result = (await send({ type: 'steps.fork', sessionId, stepId: step.id })) as {
          sessionId: string;
        };
        onClose();
        navigate({ name: 'chat', sessionId: result.sessionId });
      } else {
        const preview = (await send({
          type: 'steps.preview',
          sessionId,
          stepId: step.id,
        })) as RevertPreview;
        setConfirmation({ step, preview });
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (previewId: string) => {
    setBusy(true);
    setError('');
    try {
      const result = (await send({ type: 'steps.revert', sessionId, previewId })) as {
        issues: string[];
      };
      if (result.issues.length) setIssues(result.issues);
      else {
        toast.success(t('steps.done'));
        onClose();
      }
    } catch (e) {
      setConfirmation(undefined);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const available = steps?.filter((step) => step[action]);
  const matched = available?.filter((step) =>
    `${step.stepNumber} ${step.summary}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const preview = confirmation?.preview;

  return (
    <Sheet open onOpenChange={(open) => !open && !busy && onClose()}>
      <SheetContent
        side="bottom"
        className="safe-x safe-bottom max-h-[80dvh] min-h-0 gap-3 px-4 pt-4"
        showCloseButton={false}
      >
        <div className="space-y-1">
          <SheetTitle>
            {issues
              ? t('steps.done')
              : confirmation || directRevert
                ? t('steps.preview')
                : t(`steps.${action}`)}
          </SheetTitle>
          <SheetDescription>
            {issues
              ? t('steps.partial')
              : confirmation || directRevert
                ? t('steps.previewDescription')
                : t('steps.pick')}
          </SheetDescription>
        </div>
        {error && (
          <p role="alert" className="break-words text-sm text-destructive">
            {t('steps.error')} {error}
          </p>
        )}
        {issues ? (
          <ul className="min-h-0 list-disc overflow-y-auto pl-5 text-sm">
            {[...new Set(issues)].map((issue) => (
              <li key={issue} className="break-words">
                {issue}
              </li>
            ))}
          </ul>
        ) : confirmation && preview ? (
          <div className="min-h-0 space-y-3 overflow-y-auto text-sm">
            <p className="break-words font-medium">
              {t('steps.number', { number: confirmation.step.stepNumber })}:{' '}
              {confirmation.step.summary}
            </p>
            {preview.fileActions.length ? (
              <ul className="list-disc space-y-1 pl-5">
                {preview.fileActions.map(({ path, type }) => (
                  <li key={`${type}:${path}`} className="break-all">
                    {t(`steps.${type}`)}: {path}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">{t('steps.noFiles')}</p>
            )}
            {preview.warnings.length > 0 && (
              <div>
                <p className="font-medium">{t('steps.warnings')}</p>
                <ul className="list-disc break-words pl-5">
                  {[...new Set(preview.warnings)].map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              </div>
            )}
            {preview.conflicts.length > 0 && (
              <div className="text-destructive">
                <p className="font-medium">{t('steps.conflicts')}</p>
                <ul className="list-disc break-words pl-5">
                  {[...new Set(preview.conflicts)].map((conflict) => (
                    <li key={conflict}>{conflict}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : directRevert ? (
          !error && <p role="status">{t('steps.previewLoading')}</p>
        ) : (
          <>
            {!!available?.length && (
              <Input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label={t('steps.search')}
                placeholder={t('steps.search')}
              />
            )}
            {!steps && !error && <p role="status">{t('steps.loading')}</p>}
            {!!steps && !available?.length && <p role="status">{t('steps.empty')}</p>}
            {!!available?.length && !matched?.length && <p role="status">{t('steps.noMatch')}</p>}
            <ul className="min-h-0 space-y-1 overflow-y-auto">
              {matched?.map((step) => (
                <li key={step.id}>
                  <Button
                    variant="outline"
                    className="h-auto min-h-11 w-full items-start justify-start whitespace-normal text-left"
                    disabled={busy}
                    onClick={() => void pick(step)}
                  >
                    <span className="shrink-0">
                      {t('steps.number', { number: step.stepNumber })}
                    </span>
                    <span className="min-w-0 break-words text-muted-foreground">
                      {step.summary}
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {t(issues ? 'common.close' : 'common.cancel')}
          </Button>
          {!issues && preview && (
            <Button
              variant="destructive"
              disabled={busy || preview.conflicts.length > 0}
              onClick={() => void confirm(preview.previewId)}
            >
              {t('steps.confirm')}
            </Button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
