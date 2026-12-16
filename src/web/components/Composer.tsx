import {
  base64ByteLength,
  MAX_IMAGE_BYTES,
  MAX_PROMPT_IMAGE_BYTES,
  MAX_PROMPT_IMAGES,
} from '@shared/attachments';
import type { ContentBlock, FsEntry, SessionState, StepAction } from '@shared/protocol';
import { pickModelOptions } from '@shared/reducer';
import {
  AtSign,
  Check,
  ChevronDown,
  File as FileIcon,
  Folder,
  Image as ImageIcon,
  ListOrdered,
  ListPlus,
  Pencil,
  Plus,
  Send,
  Square,
  Trash2,
} from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { CommandPalette } from '@/components/CommandPalette';
import { DictationButton, DictationStatus } from '@/components/Dictation';
import { currentValue, StatusStrip, selectOptions } from '@/components/StatusStrip';
import { UsageBar } from '@/components/UsageBar';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Textarea } from '@/components/ui/textarea';
import { useT } from '@/i18n';
import { insertAtCaret } from '@/lib/dictation/helpers';
import { useDictation } from '@/lib/dictation/use-dictation';
import { type DraftImage, type DraftMention, loadDraft, saveDraft } from '@/lib/drafts';
import { useDesktop, useFinePointer } from '@/lib/use-desktop';
import { send } from '@/lib/ws';
import { useStore } from '@/store';

type Mention = DraftMention;

const MENTION_MAX = 30;

export function Composer({
  sessionId,
  state,
  agentReady,
  onStepAction,
  planControl,
}: {
  sessionId: string;
  state?: SessionState;
  agentReady: boolean;
  onStepAction?: (action: StepAction) => void;
  planControl?: ReactNode;
}) {
  const t = useT();
  const enterToSend = useStore((s) => s.prefs.enterToSend);
  const sendMode = useStore((s) => s.prefs.sendMode);
  const agentInfo = useStore((s) => s.agentInfo);
  // The chat remounts per session, so the draft is read once per session.
  const [draft] = useState(() => loadDraft(sessionId));
  const [text, setText] = useState(draft.text);
  const [images, setImages] = useState<DraftImage[]>(draft.images);
  const [mentions, setMentions] = useState<Mention[]>(draft.mentions);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionQ, setMentionQ] = useState('');
  const [cmdOpen, setCmdOpen] = useState(false);
  const [fsResults, setFsResults] = useState<FsEntry[]>([]);
  const [fsLoading, setFsLoading] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isReadingImages, setIsReadingImages] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [overflow, setOverflow] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const queueTriggerRef = useRef<HTMLButtonElement>(null);
  const queueBaseline = useRef<number | null>(null);
  const suppressQueueAutoOpen = useRef(false);
  const actionAfterClose = useRef<'mention' | 'command' | null>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fsSeq = useRef(0);
  const submitting = useRef(false);
  const readingImages = useRef(false);
  // Drop stale FileReader results when an edit is cancelled.
  const draftEpoch = useRef(0);
  const dictation = useDictation((transcript) => {
    const input = taRef.current;
    if (!input) return;
    const insertion = insertAtCaret(
      input.value,
      transcript,
      input.selectionStart,
      input.selectionEnd,
    );
    input.value = insertion.value;
    input.setSelectionRange(insertion.caret, insertion.caret);
    setText(insertion.value);
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(insertion.caret, insertion.caret);
    });
  });

  const working =
    state?.turn === 'working' ||
    state?.turn === 'awaitingPermission' ||
    state?.turn === 'cancelling';
  const cwd = state?.cwd ?? '';
  // /btw works via declared chains support too — the real agent doesn't list it
  // in availableCommands.
  const btwOk = state?.commands.some((c) => c.name === 'btw') || agentInfo?.caps.chains === true;
  const modelOpt = state ? pickModelOptions(state).model : undefined;
  const modelImages = modelOpt
    ? selectOptions(modelOpt).find((o) => o.value === currentValue(modelOpt))?.supportsImages
    : undefined;
  const queueCount = state?.queue.length ?? 0;
  const hasContent = !!text.trim() || images.length > 0 || mentions.length > 0;
  const asideDraft =
    text.trim().startsWith('/btw ') && btwOk && images.length === 0 && mentions.length === 0;
  const showStop = working === true && !hasContent && !editingId;
  const showSendOptions = !editingId && !asideDraft && hasContent;
  const queueApplies = working === true || queueCount > 0;
  const effectiveSendMode = queueApplies ? sendMode : 'direct';
  const showSendModeOptions = showSendOptions && queueApplies;
  const alternateSendMode = effectiveSendMode === 'direct' ? 'queue' : 'direct';
  const desktop = useDesktop();
  const finePointer = useFinePointer();
  const keyboardHints = desktop || finePointer;
  const placeholder = agentReady
    ? keyboardHints && enterToSend && queueApplies
      ? t(
          sendMode === 'direct'
            ? 'composer.placeholder.directShortcut'
            : 'composer.placeholder.queueShortcut',
        )
      : t('composer.placeholder')
    : t('chat.agentNotReady');

  useEffect(() => {
    if (!state) return;
    if (queueBaseline.current === null) {
      queueBaseline.current = queueCount;
      return;
    }
    if (queueCount > queueBaseline.current && !suppressQueueAutoOpen.current) setQueueOpen(true);
    queueBaseline.current = queueCount;
    if (queueCount === 0) setQueueOpen(false);
  }, [queueCount, state]);

  // Debounced /api/fs lookup; fsSeq discards out-of-order responses.
  const fetchMention = useCallback(
    (q: string) => {
      if (debounce.current) clearTimeout(debounce.current);
      const seq = ++fsSeq.current;
      setFsLoading(true);
      debounce.current = setTimeout(() => {
        fetch(
          `/api/fs?cwd=${encodeURIComponent(cwd)}&q=${encodeURIComponent(q)}&limit=${MENTION_MAX}`,
        )
          .then((r) => (r.ok ? r.json() : Promise.reject()))
          .then((d: { entries: FsEntry[] }) => {
            if (fsSeq.current !== seq) return;
            setFsResults(
              [...d.entries].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'dir' ? -1 : 1)),
            );
            setFsLoading(false);
          })
          .catch(() => {
            if (fsSeq.current !== seq) return;
            setFsResults([]);
            setFsLoading(false);
          });
      }, 200);
    },
    [cwd],
  );

  const onTextChange = (v: string) => {
    const cmd = v.trim();
    if (
      onStepAction &&
      !editingId &&
      !images.length &&
      !mentions.length &&
      /\s$/.test(v) &&
      (cmd === '/fork' || cmd === '/revert')
    ) {
      setText('');
      onStepAction(cmd === '/fork' ? 'fork' : 'revert');
      return;
    }
    setText(v);
    const caret = taRef.current?.selectionStart ?? v.length;
    const m = v.slice(0, caret).match(/@([\p{L}\p{N}_\-./]*)$/u);
    if (m) {
      setMentionOpen(true);
      setMentionQ(m[1] ?? '');
      fetchMention(m[1] ?? '');
    } else if (v.trim() === '/') {
      setCmdOpen(true);
      setText('');
    } else {
      setMentionOpen(false);
    }
  };

  // cwd arrives with the session snapshot — refresh an open mention list when it does.
  // biome-ignore lint/correctness/useExhaustiveDependencies: refetch only when cwd changes
  useEffect(() => {
    if (mentionOpen) fetchMention(mentionQ);
  }, [cwd]);

  const pickMention = (e: FsEntry) => {
    const caret = taRef.current?.selectionStart ?? text.length;
    const replaced = text.slice(0, caret).replace(/@[\p{L}\p{N}_\-./]*$/u, '');
    setText(replaced + text.slice(caret));
    setMentions((ms) => [
      ...ms,
      { name: e.path, uri: `file://${cwd.replace(/\/+$/, '')}/${e.path}` },
    ]);
    setMentionOpen(false);
    taRef.current?.focus();
  };

  const submit = useCallback(
    async (requestedMode: typeof sendMode = sendMode) => {
      const mode = requestedMode === 'queue' && !queueApplies ? 'direct' : requestedMode;
      if (submitting.current || readingImages.current) return;
      dictation.cancel();
      const blocks: ContentBlock[] = [];
      const trimmed = text.trim();
      if (
        onStepAction &&
        !editingId &&
        !images.length &&
        !mentions.length &&
        (trimmed === '/fork' || trimmed === '/revert')
      ) {
        setText('');
        onStepAction(trimmed === '/fork' ? 'fork' : 'revert');
        return;
      }
      const isAside = trimmed.startsWith('/btw ') && btwOk && !images.length && !mentions.length;
      if (trimmed) blocks.push({ type: 'text', text: trimmed });
      for (const m of mentions) blocks.push({ type: 'resource_link', uri: m.uri, name: m.name });
      for (const img of images)
        blocks.push({ type: 'image', data: img.data, mimeType: img.mimeType });
      if (blocks.length === 0) return;
      const epoch = draftEpoch.current;
      submitting.current = true;
      setIsSubmitting(true);
      suppressQueueAutoOpen.current = mode === 'direct';
      try {
        await send(
          isAside
            ? { type: 'aside.ask', sessionId, question: trimmed.slice(5) }
            : editingId
              ? { type: 'prompt.update', sessionId, id: editingId, blocks }
              : {
                  type: 'prompt.enqueue',
                  sessionId,
                  blocks,
                  ...(mode === 'direct' ? { immediate: true } : {}),
                },
        );
        if (draftEpoch.current !== epoch) return;
        // Clear what was sent, not changes made while waiting for the ack.
        setText((current) => (current === text ? '' : current));
        if (!isAside) {
          if (images.length) setImages((current) => current.filter((img) => !images.includes(img)));
          if (mentions.length) {
            setMentions((current) => current.filter((mention) => !mentions.includes(mention)));
          }
          setEditingId(null);
        }
      } catch (e) {
        const msg = (e as Error).message;
        void import('sonner').then(({ toast }) =>
          toast.error(
            !isAside && editingId && /not found/i.test(msg) ? t('composer.editGone') : msg,
          ),
        );
        // The queued item may already have been sent; drop edit mode so a retry enqueues fresh.
        if (!isAside && draftEpoch.current === epoch) setEditingId(null);
      } finally {
        suppressQueueAutoOpen.current = false;
        submitting.current = false;
        setIsSubmitting(false);
      }
    },
    [
      text,
      mentions,
      images,
      sessionId,
      btwOk,
      editingId,
      t,
      dictation.cancel,
      onStepAction,
      queueApplies,
      sendMode,
    ],
  );

  const cancelEdit = () => {
    dictation.cancel();
    draftEpoch.current++;
    setEditingId(null);
    setText('');
    setImages([]);
    setMentions([]);
  };

  const onFiles = async (files: File[]) => {
    if (!files.length || readingImages.current) return;
    readingImages.current = true;
    setIsReadingImages(true);
    const epoch = draftEpoch.current;
    const added: DraftImage[] = [];
    let totalBytes = images.reduce((total, img) => total + base64ByteLength(img.data), 0);
    let totalWarningShown = false;
    try {
      const { toast } = await import('sonner');
      for (const file of files) {
        if (draftEpoch.current !== epoch) return;
        if (images.length + added.length >= MAX_PROMPT_IMAGES) {
          toast.warning(t('composer.imageCountLimit', { count: MAX_PROMPT_IMAGES }));
          break;
        }
        if (file.size > MAX_IMAGE_BYTES) {
          toast.warning(
            t('composer.imageTooLarge', { name: file.name, limit: MAX_IMAGE_BYTES / 1024 ** 2 }),
          );
          continue;
        }
        if (totalBytes + file.size > MAX_PROMPT_IMAGE_BYTES) {
          if (!totalWarningShown) {
            toast.warning(
              t('composer.imageTotalLimit', { limit: MAX_PROMPT_IMAGE_BYTES / 1024 ** 2 }),
            );
            totalWarningShown = true;
          }
          continue;
        }
        const data = await new Promise<string | null>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
          reader.onerror = reader.onabort = () => resolve(null);
          reader.readAsDataURL(file);
        });
        if (draftEpoch.current !== epoch) return;
        if (data === null) {
          toast.warning(t('composer.imageReadError', { name: file.name }));
          continue;
        }
        added.push({ data, mimeType: file.type || 'image/png', name: file.name });
        totalBytes += file.size;
      }
      if (draftEpoch.current === epoch && added.length) setImages((prev) => [...prev, ...added]);
    } finally {
      readingImages.current = false;
      setIsReadingImages(false);
    }
  };

  useEffect(() => {
    return () => {
      draftEpoch.current++;
    };
  }, []);

  // Editing a queued prompt borrows the composer; that text is not the draft.
  useEffect(() => {
    if (!editingId) saveDraft(sessionId, { text, images, mentions });
  }, [sessionId, text, images, mentions, editingId]);

  // Auto-grow on text or available-width changes; scroll only beyond ~6 lines.
  // biome-ignore lint/correctness/useExhaustiveDependencies: text is a resize trigger
  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    const resize = () => {
      el.style.height = 'auto';
      const max = 6 * 24;
      const height = el.scrollHeight;
      el.style.height = `${Math.min(height, max)}px`;
      setOverflow(height > max);
    };
    let width = el.clientWidth;
    resize();
    const observer = new ResizeObserver(() => {
      const nextWidth = el.clientWidth;
      if (nextWidth === width) return;
      width = nextWidth;
      resize();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [text]);

  const sendActionLabel = showStop
    ? t('composer.stop')
    : editingId
      ? t('composer.saveEdit')
      : asideDraft
        ? t('aside.ask')
        : effectiveSendMode === 'direct'
          ? t('composer.sendDirect')
          : t('composer.sendToQueue');
  const sendActionDisabled = showStop
    ? false
    : !agentReady || isSubmitting || isReadingImages || !hasContent;
  const sendActionIcon = showStop ? (
    <Square className="size-4 fill-current" />
  ) : editingId ? (
    <Check className="size-5" />
  ) : effectiveSendMode === 'direct' || asideDraft ? (
    <Send className="size-5" />
  ) : (
    <ListPlus className="size-5" />
  );
  const runSendAction = () => {
    if (showStop) void send({ type: 'cancel', sessionId }).catch(() => {});
    else void submit();
  };

  return (
    <div
      data-testid="composer-dock"
      className="pane-chat safe-x relative shrink-0 bg-background px-3 pb-[calc(0.5rem+env(safe-area-inset-bottom))] pt-2"
    >
      {(planControl || queueCount > 0) && (
        <Collapsible
          className="flex flex-col"
          open={queueOpen && queueCount > 0}
          onOpenChange={setQueueOpen}
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || !queueOpen) return;
            e.preventDefault();
            e.stopPropagation();
            setQueueOpen(false);
            if (editingId) taRef.current?.focus();
            else queueTriggerRef.current?.focus();
          }}
        >
          <div className="flex min-h-11 items-center gap-2 text-xs text-muted-foreground">
            {planControl}
            {queueCount > 0 && (
              <CollapsibleTrigger asChild>
                <button
                  type="button"
                  data-testid="queue-trigger"
                  ref={queueTriggerRef}
                  className="flex min-h-11 items-center gap-1.5 rounded-md px-2 hover:bg-accent"
                >
                  <ListOrdered className="size-4" />
                  {t('composer.queue', { count: queueCount })}
                  <ChevronDown
                    className={`size-3 transition-transform ${queueOpen ? '' : 'rotate-180'}`}
                  />
                </button>
              </CollapsibleTrigger>
            )}
          </div>
          <CollapsibleContent asChild>
            <section
              className="order-first mb-1 max-h-[min(30dvh,16rem)] space-y-1.5 overflow-y-auto overscroll-contain rounded-xl border bg-card p-2"
              aria-label={t('composer.queue', { count: queueCount })}
            >
              {state?.queue.map((item) => {
                const queuedText = item.blocks
                  .filter((b) => b.type === 'text')
                  .map((b) => b.text)
                  .join(' ');
                const imgCount = item.blocks.filter((b) => b.type === 'image').length;
                const fileCount = item.blocks.filter(
                  (b) => b.type !== 'text' && b.type !== 'image',
                ).length;
                const attachments = imgCount + fileCount;
                return (
                  <div
                    key={item.id}
                    className={`flex min-w-0 items-center gap-1 rounded-lg border px-2 py-1 ${
                      item.id === editingId ? 'border-primary bg-primary/5' : 'bg-muted/40'
                    }`}
                  >
                    <span className="min-w-0 flex-1 break-words text-sm" title={queuedText}>
                      {queuedText || t('composer.attachments', { count: attachments })}
                    </span>
                    {imgCount > 0 && (
                      <span className="flex shrink-0 items-center gap-0.5 text-xs text-muted-foreground">
                        <ImageIcon className="size-3.5" />
                        {imgCount}
                      </span>
                    )}
                    {fileCount > 0 && (
                      <span className="flex shrink-0 items-center gap-0.5 text-xs text-muted-foreground">
                        <FileIcon className="size-3.5" />
                        {fileCount}
                      </span>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-11 shrink-0"
                      aria-label={t('composer.sendNow')}
                      title={t('composer.sendNow')}
                      disabled={!agentReady || item.id === editingId}
                      onClick={() => {
                        setQueueOpen(false);
                        taRef.current?.focus();
                        send({ type: 'prompt.sendNow', sessionId, id: item.id }).catch(
                          (e) =>
                            void import('sonner').then(({ toast }) =>
                              toast.error((e as Error).message),
                            ),
                        );
                      }}
                    >
                      <Send className="size-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-11 shrink-0"
                      aria-label={t('composer.editQueued')}
                      disabled={
                        isSubmitting ||
                        isReadingImages ||
                        editingId != null ||
                        !!text.trim() ||
                        images.length > 0 ||
                        mentions.length > 0
                      }
                      onClick={() => {
                        // Edit in place: keep the item queued; prompt.update preserves its position.
                        dictation.cancel();
                        setEditingId(item.id);
                        setText(
                          item.blocks
                            .filter((b) => b.type === 'text')
                            .map((b) => b.text)
                            .join('\n'),
                        );
                        setImages(
                          item.blocks
                            .filter((b) => b.type === 'image')
                            .map((b) => ({ data: b.data, mimeType: b.mimeType, name: 'image' })),
                        );
                        setMentions(
                          item.blocks
                            .filter((b) => b.type === 'resource_link')
                            .map((b) => ({ name: b.name ?? b.uri, uri: b.uri })),
                        );
                        setQueueOpen(false);
                        requestAnimationFrame(() => taRef.current?.focus());
                      }}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-11 shrink-0"
                      aria-label={t('composer.removeQueued')}
                      onClick={() => {
                        if (item.id === editingId) cancelEdit();
                        if (queueCount === 1) taRef.current?.focus();
                        else queueTriggerRef.current?.focus();
                        send({ type: 'prompt.remove', sessionId, id: item.id }).catch(
                          (e) =>
                            void import('sonner').then(({ toast }) =>
                              toast.error((e as Error).message),
                            ),
                        );
                      }}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                );
              })}
            </section>
          </CollapsibleContent>
        </Collapsible>
      )}
      {mentionOpen && (
        <div className="absolute inset-x-3 bottom-full mb-1 max-h-[40dvh] overflow-y-auto rounded-xl border bg-popover shadow-lg">
          {fsResults.length === 0 ? (
            <p className="px-4 py-4 text-center text-sm text-muted-foreground">
              {fsLoading ? t('common.loading') : t('composer.noMatches')}
            </p>
          ) : (
            fsResults.map((e) => (
              <button
                key={e.path}
                type="button"
                className="flex min-h-11 w-full items-center gap-2.5 px-3 text-left hover:bg-accent"
                onClick={() => pickMention(e)}
              >
                {e.kind === 'dir' ? (
                  <Folder className="size-4 shrink-0 text-primary" />
                ) : (
                  <FileIcon className="size-4 shrink-0 text-muted-foreground" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">
                    {e.path.split('/').pop()}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">{e.path}</span>
                </span>
              </button>
            ))
          )}
        </div>
      )}

      {mentions.length > 0 && (
        <div className="mb-1.5 flex flex-wrap gap-1">
          {mentions.map((m) => (
            <button
              key={m.uri}
              type="button"
              className="min-h-10 max-w-full break-all rounded-md bg-accent px-2 py-1 text-left text-xs text-accent-foreground"
              onClick={() => setMentions((ms) => ms.filter((x) => x.uri !== m.uri))}
            >
              @{m.name} ×
            </button>
          ))}
        </div>
      )}
      {images.length > 0 && (
        <div className="mb-1.5 flex gap-2 overflow-x-auto">
          {images.map((img) => (
            <button
              key={`${img.name}-${img.data.length}`}
              type="button"
              className="relative shrink-0"
              onClick={() => setImages((im) => im.filter((x) => x !== img))}
            >
              <img
                src={`data:${img.mimeType};base64,${img.data}`}
                alt={img.name}
                className="size-14 rounded-lg border object-cover"
              />
              <span className="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-foreground text-[10px] text-background">
                ×
              </span>
            </button>
          ))}
        </div>
      )}

      {editingId && (
        <div className="mb-1.5 flex items-center gap-2 rounded-lg border border-primary/50 bg-primary/5 px-3 py-1.5 text-xs">
          <Pencil className="size-3.5 shrink-0 text-primary" />
          <span className="min-w-0 flex-1 truncate">{t('composer.editing')}</span>
          <Button
            variant="ghost"
            size="icon"
            className="size-10 shrink-0"
            aria-label={t('common.cancel')}
            onClick={cancelEdit}
          >
            ×
          </Button>
        </div>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files ?? []);
          e.currentTarget.value = '';
          void onFiles(files);
        }}
      />
      <div className="min-w-0 rounded-xl border border-input bg-card shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
        <DictationStatus dictation={dictation} />
        <Textarea
          ref={taRef}
          value={text}
          onChange={(e) => onTextChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || mentionOpen) return;
            if ((e.ctrlKey || e.metaKey) && showSendOptions) {
              e.preventDefault();
              submit(alternateSendMode);
              return;
            }
            if (enterToSend) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder={placeholder}
          disabled={!agentReady}
          rows={1}
          className={`max-h-36 min-h-11 w-full min-w-0 resize-none rounded-xl border-0 bg-transparent px-3 py-2.5 shadow-none focus-visible:ring-0 dark:bg-transparent ${
            overflow ? 'overflow-y-auto' : 'overflow-y-hidden'
          }`}
        />
        <div className="flex min-w-0 items-center gap-0.5 p-1">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-11 shrink-0"
                aria-label={t('composer.actions')}
              >
                <Plus className="size-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              side="top"
              onCloseAutoFocus={(e) => {
                const action = actionAfterClose.current;
                actionAfterClose.current = null;
                if (action) {
                  e.preventDefault();
                  if (action === 'mention') taRef.current?.focus();
                }
              }}
            >
              <DropdownMenuItem
                className="min-h-11"
                disabled={modelImages === false || isReadingImages}
                title={modelImages === false ? t('composer.noImages') : undefined}
                onSelect={() => fileRef.current?.click()}
              >
                <ImageIcon className="size-5" />
                {t('composer.attach')}
              </DropdownMenuItem>
              <DropdownMenuItem
                className="min-h-11"
                onSelect={() => {
                  actionAfterClose.current = 'mention';
                  setText((v) => `${v}@`);
                  setMentionOpen(true);
                  setMentionQ('');
                  fetchMention('');
                  taRef.current?.focus();
                }}
              >
                <AtSign className="size-5" />
                {t('composer.mention')}
              </DropdownMenuItem>
              <DropdownMenuItem
                className="min-h-11"
                onSelect={() => {
                  actionAfterClose.current = 'command';
                  setCmdOpen(true);
                }}
              >
                <span
                  aria-hidden="true"
                  className="flex size-6 items-center justify-center rounded-md border text-sm font-semibold"
                >
                  /
                </span>
                {t('cmd.title')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <DictationButton dictation={dictation} disabled={!agentReady} />
          <StatusStrip state={state} sessionId={sessionId} />
          {state?.usage && <UsageBar state={state} />}
          <div className="ml-auto flex shrink-0 items-center pl-1">
            {showSendModeOptions ? (
              <div className="flex h-11 shrink-0 overflow-hidden rounded-full bg-primary text-primary-foreground shadow-xs">
                <Button
                  size="icon"
                  variant="default"
                  className="h-full w-11 rounded-none bg-transparent hover:bg-primary-foreground/10"
                  aria-label={sendActionLabel}
                  disabled={sendActionDisabled}
                  aria-busy={isSubmitting}
                  onClick={runSendAction}
                >
                  {sendActionIcon}
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="default"
                      size="icon"
                      className="h-full w-9 rounded-none border-l border-primary-foreground/20 bg-transparent hover:bg-primary-foreground/10"
                      aria-label={t('composer.sendOptions')}
                      disabled={!agentReady || isSubmitting || isReadingImages}
                    >
                      <ChevronDown className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" side="top">
                    {effectiveSendMode === 'direct' ? (
                      <DropdownMenuItem className="min-h-11" onSelect={() => void submit('queue')}>
                        <ListPlus className="size-5" />
                        <span>{t('composer.sendToQueue')}</span>
                        <span className="ml-auto pl-4 text-xs text-muted-foreground">
                          {t('composer.shortcutHint')}
                        </span>
                      </DropdownMenuItem>
                    ) : (
                      <DropdownMenuItem className="min-h-11" onSelect={() => void submit('direct')}>
                        <Send className="size-5" />
                        <span>{t('composer.sendDirect')}</span>
                        <span className="ml-auto pl-4 text-xs text-muted-foreground">
                          {t('composer.shortcutHint')}
                        </span>
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ) : (
              <Button
                size="icon"
                variant={showStop ? 'destructive' : 'default'}
                className="size-11 shrink-0 rounded-full"
                aria-label={sendActionLabel}
                disabled={sendActionDisabled}
                aria-busy={isSubmitting}
                onClick={runSendAction}
              >
                {sendActionIcon}
              </Button>
            )}
          </div>
        </div>
      </div>

      <CommandPalette
        open={cmdOpen}
        onOpenChange={setCmdOpen}
        commands={state?.commands ?? []}
        onStepAction={onStepAction}
        onPick={(name) => {
          setText(`/${name} `);
          taRef.current?.focus();
        }}
      />
    </div>
  );
}
