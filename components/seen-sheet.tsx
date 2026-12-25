"use client";

import Link from "next/link";
import type { Route } from "next";
import { useState, useTransition, type CSSProperties } from "react";
import { Button } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { FilmHeader, GrowingTextarea, REVIEW_PLACEHOLDER, Tick } from "@/components/log-film";
import { StarRatingInput } from "@/components/star-rating";
import { REVIEW_MAX_CHARS } from "@/lib/config";
import type { ListedFilm } from "@/lib/films/types";
import { marksSpoilers } from "@/lib/logs/log";
import type { MyLog } from "@/lib/logs/mine";
import { logStore } from "@/lib/logs/store";

/** The one thing the page asks after a rating. It opens the box a review is written in. */
export const WRITE_INVITATION = "What was it going for?";

export const quietButton =
  "min-h-11 cursor-pointer text-left text-sm text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink";

type SeenSheetProps = {
  open: boolean;
  film: ListedFilm;
  /** The person's log of the film, once they have rated it. */
  log: MyLog | null;
  /** The rating to show: the one they chose a moment ago, or the one in their log. */
  rating: number | null;
  /** "Saving" or "Saved", or "" before the film is rated. */
  status: string;
  /** True to open with the review box, for a film that is rated and has no review. */
  writing: boolean;
  onRate: (rating: number, how: "pressed" | "keys") => void;
  onClose: () => void;
};

/**
 * The window a poster on "Seen any of these?" opens (#336): the log window in a short form. The film, and stars
 * at their full size, which a finger can press. A rating is saved as it is chosen. Once there is one, the window
 * asks one question, and answering it is writing the review.
 *
 * On a phone it is a sheet that rises from the bottom of the screen, like the log window (components/dialog.tsx).
 */
export function SeenSheet({ open, film, log, rating, status, writing: startsWriting, onRate, onClose }: SeenSheetProps) {
  const [writing, setWriting] = useState(startsWriting);
  const [text, setText] = useState("");
  const [onlyMe, setOnlyMe] = useState(false);
  const [spoilers, setSpoilers] = useState(false);
  const [problem, setProblem] = useState("");
  const [saving, startSaving] = useTransition();
  const hasWords = text.trim() !== "";

  function save() {
    if (!log || saving) return;
    setProblem("");
    startSaving(async () => {
      // Through the one seam for logs: the review goes to the log's own route, which checks it like any other.
      const written = await logStore.writeReview(log.id, { text, spoilers: marksSpoilers({ text, spoilers }), onlyMe });
      if (!written.ok) return setProblem(written.reason);
      setWriting(false);
    });
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={film.title}
      sheet
      style={{ "--accent": film.accent } as CSSProperties}
      head={
        <p role="status" className="min-h-5 text-sm text-soft">
          {status}
        </p>
      }
    >
      <FilmHeader film={film} heading>
        <div ref={focusStars} className="mt-2" onPointerDown={starsPressed}>
          <StarRatingInput name="seen-rating" value={rating} onChange={(next) => onRate(next, wasPressed() ? "pressed" : "keys")} />
        </div>
      </FilmHeader>

      {log && !writing && (
        <div className="mt-4 border-t border-line pt-3">
          {/* Review text is always rendered as text, never as HTML. */}
          {log.text !== "" && <blockquote className="mt-1 mb-2 line-clamp-3 font-read text-[19px] leading-normal wrap-anywhere">{log.text}</blockquote>}
          <div className="flex flex-wrap items-center gap-x-6">
            {log.text === "" ? (
              <button type="button" onClick={() => setWriting(true)} className={quietButton}>
                {WRITE_INVITATION}
              </button>
            ) : (
              <Link href={`/reviews/${log.id}` as Route} onClick={onClose} className={`inline-flex items-center ${quietButton}`}>
                Read review
              </Link>
            )}
            <Link href={`/films/${film.id}` as Route} onClick={onClose} className={`inline-flex items-center ${quietButton}`}>
              Film page
            </Link>
          </div>
        </div>
      )}

      {log && writing && log.text === "" && (
        <form
          noValidate
          className="mt-4 border-t border-line pt-4"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
            event.preventDefault();
            save();
          }}
        >
          <GrowingTextarea
            name="text"
            value={text}
            maxLength={REVIEW_MAX_CHARS}
            aria-label="Your review"
            placeholder={REVIEW_PLACEHOLDER}
            autoFocus
            className="min-h-[6.2em] font-read text-xl leading-[1.55]"
            onChange={(event) => setText(event.target.value)}
          />
          <p role="alert" className="mt-3 text-sm empty:hidden">
            {problem}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-5">
            <Tick label="Only you can see this" checked={onlyMe} onChange={setOnlyMe} />
            {/* Only once something is written: with no words there is nothing to cover. */}
            {hasWords && <Tick label="Mark as spoiler" checked={spoilers} onChange={setSpoilers} />}
            <Button type="submit" variant="accent" disabled={saving || !hasWords} className="ml-auto min-w-28">
              {saving ? "Saving" : "Save"}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

/** When a pointer last went down on a row of stars. A change that follows at once was pressed, and any other came from the keys. */
let pressed = 0;
const PRESS_TO_CHANGE_MS = 1_000;

/** True when the stars were pressed a moment ago, by a finger or a mouse. */
export function wasPressed(): boolean {
  return Date.now() - pressed < PRESS_TO_CHANGE_MS;
}

/** Call it when a pointer goes down on a row of stars. */
export function starsPressed(): void {
  pressed = Date.now();
}

/** Puts the keyboard on the stars when the window opens: on the rating already chosen, or on the first star. */
function focusStars(stars: HTMLElement | null) {
  const target = stars?.querySelector<HTMLElement>("input[type=radio]:checked") ?? stars?.querySelector<HTMLElement>("input[type=radio]");
  target?.setAttribute("autofocus", "");
}
