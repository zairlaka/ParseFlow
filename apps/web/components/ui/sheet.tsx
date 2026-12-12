'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Button } from './button';

interface SheetProps {
  title: string;
  description?: string;
  onClose: () => void;
  /** Controls shown before Close in the header. */
  actions?: ReactNode;
  children: ReactNode;
}

/**
 * A full-height panel that slides in from the right. Escape and a click on the backdrop close it.
 * Keys are handled on the panel itself, so Escape closes the topmost layer only, not the one beneath.
 */
export function Sheet({ title, description, onClose, actions, children }: SheetProps) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-foreground/35"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex h-full w-full max-w-6xl flex-col border-l border-border bg-card"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <header className="flex items-center justify-between gap-4 border-b border-border px-5 py-3">
          <div className="min-w-0">
            <h2 id={titleId} className="truncate text-base font-semibold">
              {title}
            </h2>
            {description && <p className="truncate text-sm text-muted-foreground">{description}</p>}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {actions}
            <Button ref={closeRef} variant="outline" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        </header>
        <div className="min-h-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
