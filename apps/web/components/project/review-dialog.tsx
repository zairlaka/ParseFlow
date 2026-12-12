'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import type { ResolveFlag } from '@parseflow/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ApiRequestError } from '@/lib/api';
import { FLAG_TYPE_LABELS, SEVERITY_TONE } from '@/lib/labels';
import { activityKey, addFlagNote, fieldsKey, flagKey, flagsKey, resolveFlag } from '@/lib/queries';
import type { FlagDetail } from '@/lib/schemas';
import { formatDateTime } from '@/lib/format';

/** The same rule the API enforces: a decision needs a note of at least three characters. */
export const ReviewFormSchema = z
  .object({
    note: z.string().trim().min(3, 'Add a short note explaining the decision').max(2000),
    fieldId: z.string(),
    correctedValue: z.string().trim().max(500),
    reason: z.string().trim().max(500),
  })
  .superRefine((v, ctx) => {
    if (v.fieldId !== '' && v.correctedValue === '') {
      ctx.addIssue({ code: 'custom', path: ['correctedValue'], message: 'Enter the corrected value, or choose no field to correct.' });
    }
  });
type ReviewForm = z.infer<typeof ReviewFormSchema>;

interface Props {
  projectId: string;
  flag: FlagDetail;
  onClose: () => void;
  onOpenSource?: (documentId: string, page?: number) => void;
}

export function ReviewDialog({ projectId, flag, onClose, onOpenSource }: Props) {
  const queryClient = useQueryClient();
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const candidates = flag.candidates.filter((c) => c.extractedFieldId !== null);
  const form = useForm<ReviewForm>({
    resolver: zodResolver(ReviewFormSchema),
    defaultValues: { note: '', fieldId: '', correctedValue: '', reason: '' },
  });

  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>('textarea')?.focus();
  }, []);

  async function refreshAll() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: flagsKey(projectId) }),
      queryClient.invalidateQueries({ queryKey: flagKey(projectId, flag.id) }),
      queryClient.invalidateQueries({ queryKey: fieldsKey(projectId) }),
      queryClient.invalidateQueries({ queryKey: activityKey(projectId) }),
    ]);
  }

  const resolve = useMutation({
    mutationFn: (body: ResolveFlag) => resolveFlag(projectId, flag.id, body),
    onSuccess: async () => {
      setDone('Decision recorded. The finding is closed and the note is kept with it.');
      setServerError(null);
      await refreshAll();
    },
    onError: (err) => { setServerError(messageOf(err)); },
  });

  const addNote = useMutation({
    mutationFn: (text: string) => addFlagNote(projectId, flag.id, text),
    onSuccess: async () => {
      form.setValue('note', '');
      setDone('Note added. The finding stays open.');
      setServerError(null);
      await refreshAll();
    },
    onError: (err) => { setServerError(messageOf(err)); },
  });

  const onSubmit = (values: ReviewForm) => {
    const body: ResolveFlag = {
      note: values.note,
      ...(values.fieldId !== ''
        ? {
            correction: {
              extractedFieldId: values.fieldId,
              correctedValue: values.correctedValue,
              ...(values.reason !== '' ? { reason: values.reason } : {}),
            },
          }
        : {}),
    };
    resolve.mutate(body);
  };

  const chooseCandidate = (fieldId: string) => {
    form.setValue('fieldId', fieldId);
    const chosen = candidates.find((c) => c.extractedFieldId === fieldId);
    if (chosen) form.setValue('correctedValue', chosen.value);
  };

  const readOnly = flag.status === 'resolved';

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-foreground/35 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        // Handled here rather than on the window, so Escape closes the source sheet first when it is open.
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className="mt-10 w-full max-w-2xl rounded-lg border border-border bg-card p-6 shadow-lg">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs text-muted-foreground">
              {FLAG_TYPE_LABELS[flag.type]} · raised {formatDateTime(flag.createdAt)}
            </p>
            <h2 id={titleId} className="text-lg font-semibold">
              {flag.fieldKey.replace(/_/g, ' ')}
            </h2>
          </div>
          <Badge tone={SEVERITY_TONE[flag.severity]}>{flag.severity}</Badge>
        </div>

        <p className="mt-4 text-sm">{flag.reason}</p>

        <section aria-labelledby={`${titleId}-candidates`} className="mt-5">
          <h3 id={`${titleId}-candidates`} className="text-sm font-medium">
            Values found
          </h3>
          {candidates.length === 0 ? (
            <p className="mt-1 text-sm text-muted-foreground">No single value to compare. Check the source document.</p>
          ) : (
            <ul className="mt-2 divide-y divide-border rounded-md border border-border text-sm">
              {candidates.map((c) => (
                <li key={c.extractedFieldId ?? c.value} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span>
                    <span className="font-medium tabular-nums">{c.value}</span>
                    <span className="text-muted-foreground"> · {c.document}{c.page ? `, page ${String(c.page)}` : ''}</span>
                  </span>
                  <div className="flex shrink-0 gap-1">
                    {onOpenSource && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          onOpenSource(c.documentId, c.page ?? undefined);
                        }}
                      >
                        View source
                      </Button>
                    )}
                    {!readOnly && (
                      <Button type="button" variant="outline" size="sm" onClick={() => { chooseCandidate(c.extractedFieldId ?? ''); }}>
                        Use this value
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-muted-foreground">
            No value is chosen automatically. Choosing one here records your decision. If it differs from the extracted reading, the original is kept and shown alongside.
          </p>
        </section>

        {!readOnly && (
          <form className="mt-5 space-y-4" onSubmit={form.handleSubmit(onSubmit)} noValidate>
            <div>
              <label htmlFor={`${titleId}-note`} className="text-sm font-medium">
                Decision note
              </label>
              <textarea
                id={`${titleId}-note`}
                rows={3}
                className="mt-1 block w-full rounded-md border border-input bg-card px-3 py-2 text-sm"
                aria-invalid={form.formState.errors.note ? 'true' : 'false'}
                aria-describedby={`${titleId}-note-error`}
                {...form.register('note')}
              />
              <p id={`${titleId}-note-error`} className="mt-1 text-xs text-destructive">
                {form.formState.errors.note?.message}
              </p>
            </div>

            <fieldset className="grid gap-3 sm:grid-cols-2">
              <legend className="text-sm font-medium">Correct a value (optional)</legend>
              <div className="sm:col-span-2">
                <label htmlFor={`${titleId}-field`} className="sr-only">
                  Field to correct
                </label>
                <select
                  id={`${titleId}-field`}
                  className="block w-full rounded-md border border-input bg-card px-3 py-2 text-sm"
                  value={form.watch('fieldId')}
                  onChange={(e) => { chooseCandidate(e.target.value); }}
                >
                  <option value="">No correction</option>
                  {candidates.map((c) => (
                    <option key={c.extractedFieldId ?? c.value} value={c.extractedFieldId ?? ''}>
                      {c.document}: {c.value}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={`${titleId}-value`} className="text-sm">
                  Corrected value
                </label>
                <input
                  id={`${titleId}-value`}
                  className="mt-1 block w-full rounded-md border border-input bg-card px-3 py-2 text-sm"
                  aria-invalid={form.formState.errors.correctedValue ? 'true' : 'false'}
                  {...form.register('correctedValue')}
                />
                <p className="mt-1 text-xs text-destructive">{form.formState.errors.correctedValue?.message}</p>
              </div>
              <div>
                <label htmlFor={`${titleId}-reason`} className="text-sm">
                  Reason (optional)
                </label>
                <input id={`${titleId}-reason`} className="mt-1 block w-full rounded-md border border-input bg-card px-3 py-2 text-sm" {...form.register('reason')} />
              </div>
            </fieldset>

            {serverError && (
              <p role="alert" className="text-sm text-destructive">
                {serverError}
              </p>
            )}
            {done && (
              <p role="status" className="text-sm">
                {done}
              </p>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Close
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={addNote.isPending}
                onClick={async () => {
                  const ok = await form.trigger('note');
                  if (ok) addNote.mutate(form.getValues('note'));
                }}
              >
                Add note only
              </Button>
              <Button type="submit" disabled={resolve.isPending}>
                {resolve.isPending ? 'Saving…' : 'Record decision'}
              </Button>
            </div>
          </form>
        )}

        {readOnly && (
          <div className="mt-5 space-y-2 text-sm">
            <p className="font-medium">Resolved</p>
            <p className="text-muted-foreground">{flag.resolutionNote ?? 'No note was recorded.'}</p>
            <Button type="button" variant="outline" onClick={onClose}>
              Close
            </Button>
          </div>
        )}

        <NotesList flag={flag} />
      </div>
    </div>
  );
}

function NotesList({ flag }: { flag: FlagDetail }) {
  if (flag.notes.length === 0) return null;
  return (
    <section aria-label="Reviewer notes" className="mt-6 border-t border-border pt-4">
      <h3 className="text-sm font-medium">Notes</h3>
      <ul className="mt-2 space-y-2 text-sm">
        {flag.notes.map((n) => (
          <li key={n.id}>
            <p>{n.body}</p>
            <p className="text-xs text-muted-foreground">
              {n.author ?? 'Reviewer'} · {formatDateTime(n.createdAt)}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function messageOf(err: unknown): string {
  if (err instanceof ApiRequestError) return err.message;
  return 'The decision could not be saved. Try again.';
}
