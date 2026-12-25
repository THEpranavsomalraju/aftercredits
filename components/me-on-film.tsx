"use client";

import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Button } from "@/components/button";
import { LeftOutOnError } from "@/components/left-out-on-error";
import { YouOnFilm, type PrintedCard } from "@/components/you-on-film";
import type { Card } from "@/lib/card/card";
import { useMyLogs } from "@/lib/logs/use-my-logs";
import { chooseReveal, readScreen, type RevealKind } from "@/lib/reveal/choose";
import type { Playing } from "@/lib/reveal/play";
import { hasSeenReveal, markRevealSeen } from "@/lib/reveal/seen";

type MeOnFilmProps = {
  card: Card;
  /** The card for the saved picture, when private logs are left out of it. Null when it is `card`, or there is none. */
  still: Card | null;
  /** True when the saved picture is `card` itself. */
  stillIsCard: boolean;
  /** True when the card is of the made-up log a laptop shows. It then steps aside for a log the browser keeps. */
  standIn: boolean;
  /** Whose card it is, for remembering in this browser that they have seen the reveal. */
  owner: string;
};

/** The reveal and everything it draws with. Fetched when it is first wanted, never with the profile. */
const loadReveal = () => import("@/components/me-on-film-reveal");
const Reveal = lazy(loadReveal);

/** If the card under a reveal has not been drawn after this long, the reveal is given up and the window shows what it has. */
const GIVE_UP_WAITING_MS = 6_000;

/**
 * "Me on film" on the person's own profile: one button, and the window it opens, which is the whole screen,
 * dark, with the "You on film" card in the middle of it (components/you-on-film.tsx).
 *
 * The first time a person presses it, a reveal plays and ends on the card: the slit-scan on a laptop, the contact
 * sheet on a phone (lib/reveal). Every later press opens the card at once, and "Play again" on the card replays
 * the reveal. With reduced motion there is no reveal. Skip and Escape end one at any moment, and a reveal that
 * cannot load or draw is left out, so the card always shows.
 *
 * It is the browser's own <dialog>, like components/dialog.tsx: keyboard focus stays inside while it is open,
 * Escape and Close end it, and focus goes back to the button. The card is only made once the window has been
 * opened, so a profile nobody opens it on never draws one.
 */
export function MeOnFilm({ standIn, owner, ...card }: MeOnFilmProps) {
  const { own, ready } = useMyLogs();
  const [open, setOpen] = useState(false);
  // Counts how many times the window has been opened. Each opening draws the card afresh.
  const [opening, setOpening] = useState(0);
  /** The reveal playing over the card, and how many have played: each one is a new showing. */
  const [reveal, setReveal] = useState<{ kind: RevealKind; run: number } | null>(null);
  const [printed, setPrinted] = useState<PrintedCard | null>(null);
  const controls = useRef<Playing | null>(null);
  const hidden = standIn && (!ready || own);

  // Before a first press, the reveal is fetched while the page has nothing else to do, with the posters it will want.
  useEffect(() => {
    if (hidden) return;
    const idle = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 1500));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    const waiting = idle(() => {
      const kind = chooseReveal({ seen: hasSeenReveal(owner), again: false }, readScreen());
      if (kind) void loadReveal().then((reveal) => reveal.preloadPosters(card.card, kind)).catch(() => {});
    });
    return () => cancel(waiting);
  }, [hidden, owner, card.card]);

  // A reveal whose card never gets drawn must not keep the window dark.
  const waitingForCard = reveal !== null && printed === null;
  useEffect(() => {
    if (!waitingForCard) return;
    const timer = setTimeout(() => setReveal(null), GIVE_UP_WAITING_MS);
    return () => clearTimeout(timer);
  }, [waitingForCard]);

  // The made-up log's card is only for a browser that keeps no log of its own.
  if (hidden) return null;

  const start = (again: boolean) => {
    const kind = chooseReveal({ seen: hasSeenReveal(owner), again }, readScreen());
    setReveal((last) => (kind ? { kind, run: (last?.run ?? 0) + 1 } : null));
  };
  const uncover = () => setReveal(null);
  const skip = () => (controls.current ? controls.current.skip() : uncover());
  const close = () => {
    setOpen(false);
    setReveal(null);
    setPrinted(null);
  };

  return (
    <>
      <Button
        onClick={() => {
          setOpening(opening + 1);
          setPrinted(null);
          start(false);
          setOpen(true);
        }}
      >
        Me on film
      </Button>
      {opening > 0 && (
        <MeOnFilmWindow
          open={open}
          onClose={close}
          covered={reveal !== null}
          onSkip={skip}
          over={
            reveal && (
              <LeftOutOnError key={`${opening}-${reveal.run}`} onError={uncover}>
                {/* Until the reveal has been fetched and the card under it drawn, the room is simply dark. */}
                <Suspense fallback={<Dark />}>
                  {printed ? <Reveal kind={reveal.kind} printed={printed} controlsRef={controls} onStart={() => markRevealSeen(owner)} onEnd={uncover} /> : <Dark />}
                </Suspense>
              </LeftOutOnError>
            )
          }
        >
          <YouOnFilm
            key={opening}
            {...card}
            standIn={standIn}
            className={`yof-in-window${reveal ? "" : " yof-quiet"}`}
            covered={reveal !== null}
            onPrinted={setPrinted}
            onPlayAgain={() => start(true)}
            // Nothing plays over a card that is not there.
            onCannotDraw={uncover}
          />
        </MeOnFilmWindow>
      )}
    </>
  );
}

/** The dark of the room before a reveal starts. */
function Dark() {
  return (
    <div className="mof-reveal" aria-hidden="true">
      <div className="mof-room" />
    </div>
  );
}

type WindowProps = {
  open: boolean;
  /** Called when the person closes the window with the Close button or the Escape key. */
  onClose: () => void;
  /** True while something plays over what the window shows. Skip and Escape then end that, and nothing under it can be reached. */
  covered?: boolean;
  onSkip?: () => void;
  /** What plays over the window: drawn above everything in it. */
  over?: React.ReactNode;
  /** The window's name. Another person's card is named for them. */
  label?: string;
  children: React.ReactNode;
};

/** The whole screen, dark, with Close in its corner and whatever it is given in the middle. */
export function MeOnFilmWindow({ open, onClose, covered = false, onSkip, over, label = "Me on film", children }: WindowProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const skipRef = useRef<HTMLButtonElement>(null);

  // Keep the browser's dialog in step with the `open` prop.
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // While something plays, Skip is the one control there is, so the keyboard starts on it. When it ends, Skip is
  // gone, and the keyboard goes to the window itself: Tab then reaches its controls in order, and Escape closes it.
  const wasCovered = useRef(false);
  useEffect(() => {
    if (open && covered) skipRef.current?.focus({ preventScroll: true });
    else if (open && wasCovered.current) ref.current?.focus({ preventScroll: true });
    wasCovered.current = open && covered;
  }, [open, covered]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      // Escape ends what is playing first. Only the next one closes the window.
      onCancel={(event) => {
        if (!covered) return;
        event.preventDefault();
        onSkip?.();
      }}
      onKeyDown={(event) => {
        if (!covered || event.key !== "Escape") return;
        event.preventDefault();
        onSkip?.();
      }}
      aria-label={label}
      tabIndex={-1}
      // The browser gives a dialog its own most width and height, so both are taken off for it to fill the screen.
      className="m-0 size-full max-h-none max-w-none overflow-auto bg-bg text-ink outline-none"
    >
      {/* The window is the whole screen, so it keeps clear of a phone's notch and home bar itself. */}
      <div
        className="flex min-h-full flex-col pr-[max(16px,env(safe-area-inset-right))] pb-[max(32px,env(safe-area-inset-bottom))] pl-[max(16px,env(safe-area-inset-left))]"
        inert={covered}
      >
        <div className="sticky top-0 z-10 flex justify-end">
          <button type="button" onClick={onClose} className="min-h-11 min-w-11 cursor-pointer rounded-xs px-1 text-soft transition-colors duration-150 ease-out hover:text-ink">
            Close
          </button>
        </div>
        {/* Nothing is drawn while it is closed, so the card's light stops with it. */}
        <div className="my-auto">{open && children}</div>
      </div>
      {open && over}
      {open && covered && (
        <button ref={skipRef} type="button" onClick={onSkip} className="mof-skip">
          Skip
        </button>
      )}
    </dialog>
  );
}
