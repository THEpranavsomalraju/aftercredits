"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/button";
import { YouOnFilm } from "@/components/you-on-film";
import type { Card } from "@/lib/card/card";
import { useMyLogs } from "@/lib/logs/use-my-logs";

type MeOnFilmProps = {
  card: Card;
  /** The card for the saved picture, when private logs are left out of it. Null when it is `card`, or there is none. */
  still: Card | null;
  /** True when the saved picture is `card` itself. */
  stillIsCard: boolean;
  /** True when the card is of the made-up log a laptop shows. It then steps aside for a log the browser keeps. */
  standIn: boolean;
};

/**
 * "Me on film" on the person's own profile: one button, and the window it opens, which is the whole screen,
 * dark, with the "You on film" card in the middle of it (components/you-on-film.tsx).
 *
 * It is the browser's own <dialog>, like components/dialog.tsx: keyboard focus stays inside while it is open,
 * Escape and Close end it, and focus goes back to the button. The card is only made once the window has been
 * opened, so a profile nobody opens it on never draws one.
 *
 * To put something before the card (the first-time reveal of #287), draw it inside <MeOnFilmWindow>, above or in
 * place of its children. The window itself knows nothing about the card.
 */
export function MeOnFilm({ standIn, ...card }: MeOnFilmProps) {
  const { own, ready } = useMyLogs();
  const [open, setOpen] = useState(false);
  // Counts how many times the window has been opened. Each opening prints the card afresh.
  const [opening, setOpening] = useState(0);

  // The made-up log's card is only for a browser that keeps no log of its own.
  if (standIn && (!ready || own)) return null;

  return (
    <>
      <Button
        onClick={() => {
          setOpening(opening + 1);
          setOpen(true);
        }}
      >
        Me on film
      </Button>
      {opening > 0 && (
        <MeOnFilmWindow open={open} onClose={() => setOpen(false)}>
          <YouOnFilm key={opening} {...card} standIn={standIn} className="yof-in-window" />
        </MeOnFilmWindow>
      )}
    </>
  );
}

type WindowProps = {
  open: boolean;
  /** Called when the person closes the window with the Close button or the Escape key. */
  onClose: () => void;
  children: React.ReactNode;
};

/** The whole screen, dark, with Close in its corner and whatever it is given in the middle. */
export function MeOnFilmWindow({ open, onClose, children }: WindowProps) {
  const ref = useRef<HTMLDialogElement>(null);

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
      aria-label="Me on film"
      // The browser gives a dialog its own most width and height, so both are taken off for it to fill the screen.
      className="m-0 size-full max-h-none max-w-none overflow-auto bg-bg text-ink"
    >
      <div className="flex min-h-full flex-col px-4 pb-8">
        <div className="sticky top-0 z-10 flex justify-end">
          <button type="button" onClick={onClose} className="min-h-11 min-w-11 cursor-pointer rounded-xs px-1 text-soft transition-colors duration-150 ease-out hover:text-ink">
            Close
          </button>
        </div>
        {/* Nothing is drawn while it is closed, so the card's light and its printing stop with it. */}
        <div className="my-auto">{open && children}</div>
      </div>
    </dialog>
  );
}
