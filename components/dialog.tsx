"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

type DialogProps = {
  open: boolean;
  /** Called when the person closes the dialog with the Close button or the Escape key. */
  onClose: () => void;
  title: string;
  children: ReactNode;
};

/**
 * A window on top of the page. It uses the browser's own <dialog>, which
 * keeps keyboard focus inside while open and hands it back when closed.
 */
export function Dialog({ open, onClose, title, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  // Keep the browser's dialog in step with the `open` prop.
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby={titleId}
      className="m-auto max-h-[calc(100dvh-32px)] w-[min(620px,calc(100vw-24px))] overflow-auto rounded-dialog border border-line bg-bg p-[22px] text-ink backdrop:bg-backdrop"
    >
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <h2 id={titleId} className="text-xl leading-tight font-semibold">
          {title}
        </h2>
        <button type="button" onClick={onClose} className="min-h-11 min-w-11 cursor-pointer px-1 text-soft">
          Close
        </button>
      </div>
      {children}
    </dialog>
  );
}
