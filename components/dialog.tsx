"use client";

import { useEffect, useId, useRef, type CSSProperties, type ReactNode } from "react";

type DialogProps = {
  open: boolean;
  /** Called when the person closes the dialog with the Close button or the Escape key. */
  onClose: () => void;
  title: string;
  children: ReactNode;
  /**
   * What sits beside Close in place of the title. The title is then the window's name for a screen reader
   * only, and the window draws its own heading.
   */
  head?: ReactNode;
  /**
   * The log window's shape: narrower, washed in the film's color, and on a phone a sheet that rises from
   * the bottom of the screen, under the thumb.
   */
  sheet?: boolean;
  /** A narrower window, for a question with one answer or a short form. */
  small?: boolean;
  /** Sets the accent color for everything inside, as `--accent`. */
  style?: CSSProperties;
};

const windowShape = "w-[min(620px,calc(100%-24px))] rounded-dialog border p-[22px]";
const smallShape = "w-[min(440px,calc(100%-24px))] rounded-dialog border p-[22px]";

const sheetShape =
  "tint sheet w-[min(540px,calc(100%-24px))] rounded-dialog border px-[26px] pt-[18px] pb-[22px] " +
  "max-[519px]:mx-0 max-[519px]:mt-auto max-[519px]:mb-0 max-[519px]:max-h-[calc(100%-40px)] max-[519px]:w-full max-[519px]:max-w-full " +
  "max-[519px]:rounded-t-2xl max-[519px]:rounded-b-none max-[519px]:border-x-0 max-[519px]:border-b-0 " +
  "max-[519px]:px-[18px] max-[519px]:pt-3 max-[519px]:pb-[max(18px,env(safe-area-inset-bottom))]";

/**
 * A window on top of the page. It uses the browser's own <dialog>, which
 * keeps keyboard focus inside while open and hands it back when closed.
 */
export function Dialog({ open, onClose, title, children, head, sheet = false, small = false, style }: DialogProps) {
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
      aria-labelledby={head === undefined ? titleId : undefined}
      aria-label={head === undefined ? undefined : title}
      style={style}
      className={`m-auto max-h-[calc(100%-32px)] overflow-auto border-line bg-bg text-base text-ink backdrop:bg-backdrop ${sheet ? sheetShape : small ? smallShape : windowShape}`}
    >
      <div className={`flex items-center justify-between gap-3 ${sheet ? "" : "mb-1.5"}`}>
        {head ?? (
          <h2 id={titleId} className="text-xl leading-tight font-semibold">
            {title}
          </h2>
        )}
        <button type="button" onClick={onClose} className="min-h-11 min-w-11 cursor-pointer px-1 text-soft">
          Close
        </button>
      </div>
      {children}
    </dialog>
  );
}
