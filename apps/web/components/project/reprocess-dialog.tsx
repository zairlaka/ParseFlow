'use client';

import { useEffect, useId, useRef } from 'react';
import { Button } from '@/components/ui/button';

interface Props {
  fileName: string;
  corrections: number;
  onClose: () => void;
  onShowFindings: () => void;
}

/** Explains why a file with reviewer corrections cannot be reprocessed, and what the reviewer can do instead. */
export function ReprocessDialog({ fileName, corrections, onClose, onShowFindings }: Props) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>('button')?.focus();
  }, []);

  const plural = corrections === 1 ? 'correction' : 'corrections';

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-foreground/35 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className="mt-16 w-full max-w-lg rounded-lg border border-border bg-card p-6 shadow-lg">
        <h2 id={titleId} className="text-base font-semibold">
          {fileName} can't be reprocessed
        </h2>
        <p className="mt-3 text-sm">
          This file has {corrections} reviewer {plural}. Reprocessing reads the file again and replaces its extracted values. Each correction
          records a decision about one of those values, so replacing the values would leave the decisions pointing at nothing.
        </p>

        <h3 className="mt-5 text-sm font-medium">What you can do</h3>
        <ul className="mt-2 list-disc space-y-2 pl-5 text-sm">
          <li>
            <span className="font-medium">Keep it as reviewed.</span> The values and corrections stay as they are. Nothing is lost.
          </li>
          <li>
            <span className="font-medium">Check the findings for this file.</span> The findings show each decision and its note.
          </li>
          <li>
            <span className="font-medium">Upload a revised version as a new document.</span> It gets its own values and is checked against the
            others, which may raise findings between the two versions.
          </li>
        </ul>
        <p className="mt-4 text-xs text-muted-foreground">The app has no unlock for this yet. Reprocessing stays unavailable for files with corrections.</p>

        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button
            onClick={() => {
              onClose();
              onShowFindings();
            }}
          >
            Show findings for this file
          </Button>
        </div>
      </div>
    </div>
  );
}
