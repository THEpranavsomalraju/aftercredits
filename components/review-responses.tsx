"use client";

import { CheckIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { firstName, joinNames, thanksNames, type ResponseKind } from "@/lib/responses/model";
import { useResponse } from "@/lib/responses/use-responses";

// A choice set as words, the way the site sets its quiet controls.
const wordsClass =
  "inline-flex cursor-pointer items-center gap-1.5 rounded-xs underline-offset-4 transition-colors duration-150 ease-out";
const linkWordsClass = `${wordsClass} text-ink underline decoration-soft hover:decoration-ink`;

const thankClass =
  "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-button font-semibold " +
  "transition-[scale,background-color,box-shadow] duration-150 ease-out active:scale-[0.97]";

type ReviewResponsesProps = {
  review: { id: string; author: string };
  /**
   * The review's own screen says who sees a thank before anything is pressed, and keeps room for
   * that line. A row in a list of reviews is smaller and says it once something is pressed.
   */
  place?: "page" | "row";
  /** Sits at the end of the row of controls: "Read review" in a list. */
  children?: ReactNode;
  className?: string;
};

/**
 * What a reader can say back to someone else's review: a thank, which its writer sees with the
 * reader's name, and "Not for me", which nobody sees and which sends that writer's reviews last
 * for this reader. One or neither, with Undo. There is no count. Nothing is drawn on the
 * reader's own review.
 */
export function ReviewResponses({ review, place = "row", children, className = "" }: ReviewResponsesProps) {
  const { said, ready, allowed, own, say } = useResponse(review);
  // True once the reader pressed something here. Only then does the line fade in: nothing moves by itself.
  const [acted, setActed] = useState(false);
  // Undo takes itself away, so the keyboard is put on the control that came back.
  const focusOn = useRef<ResponseKind | null>(null);
  const thank = useRef<HTMLButtonElement>(null);
  const less = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (focusOn.current === null) return;
    (focusOn.current === "thanks" ? thank : less).current?.focus();
    focusOn.current = null;
  }, [said]);

  if (own) return null;

  const name = firstName(review.author);
  // Until the browser's store and the profile are read, the controls keep their place but cannot be seen or pressed.
  const known = ready && allowed;
  const onPage = place === "page";

  function press(kind: ResponseKind | null) {
    setActed(true);
    if (kind === null) focusOn.current = said;
    say(kind);
  }

  const note =
    said === "less"
      ? `You’ll see fewer reviews from ${name}.`
      : said === "thanks"
        ? `Only ${name} sees your name.`
        : onPage
          ? `If you thank ${name}, only ${name} sees your name. Nobody sees “Not for me”.`
          : "";

  return (
    <div className={`${known ? "" : "invisible"} ${className}`}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        <span role="group" aria-label={`Your response to the review by ${review.author}`} className="flex flex-wrap items-center gap-x-5 gap-y-1">
          {said !== "less" && (
            <button
              ref={thank}
              type="button"
              aria-pressed={said === "thanks"}
              // The name starts with the words on the button, then says whose review it is.
              aria-label={`${said === "thanks" ? "Thanked" : `Thank ${name}`}: review by ${review.author}`}
              onClick={() => press(said === "thanks" ? null : "thanks")}
              className={`${thankClass} ${onPage ? "min-h-11 px-5" : "tap-room min-h-9 px-3.5 text-[15px]"} ${
                // No dimming under the pointer: on some films' colors that takes the word under 4.5:1.
                said === "thanks" ? "bg-accent text-bg" : "text-ink inset-ring inset-ring-line hover:inset-ring-soft"
              }`}
            >
              {said === "thanks" && <CheckIcon aria-hidden="true" weight="bold" className="size-4" />}
              {said === "thanks" ? "Thanked" : `Thank ${name}`}
            </button>
          )}
          {said !== "thanks" && (
            <button
              ref={less}
              type="button"
              aria-pressed={said === "less"}
              aria-label={`Not for me: review by ${review.author}`}
              onClick={() => press(said === "less" ? null : "less")}
              className={`${wordsClass} min-h-11 text-[15px] ${said === "less" ? "font-semibold text-ink" : "text-soft hover:text-ink"}`}
            >
              {said === "less" && <CheckIcon aria-hidden="true" weight="bold" className="size-4" />}
              Not for me
            </button>
          )}
          {said !== null && (
            <button type="button" onClick={() => press(null)} className={`${linkWordsClass} min-h-11 text-[15px]`}>
              Undo
            </button>
          )}
        </span>
        {children}
      </div>
      {/* Always here, so a screen reader hears the line when it changes. */}
      <p role="status" className={`text-sm text-soft ${onPage ? "mt-2 min-h-[22px]" : note ? "mb-1" : ""} ${acted ? "settle" : ""}`}>
        {note && <span key={note}>{note}</span>}
      </p>
    </div>
  );
}

/**
 * Who thanked the writer for one review, for the writer alone: "Thanks from ann, bo and 4 others".
 * The others open into their names. Nothing is drawn when nobody did.
 */
export function ThanksReceived({ names, place = "row", className = "" }: { names: string[] | undefined; place?: "page" | "row"; className?: string }) {
  const [showAll, setShowAll] = useState(false);
  if (!names || names.length === 0) return null;

  const { named, others } = thanksNames(names, showAll);

  return (
    <div className={className}>
      <p
        className={`wrap-anywhere tabular-nums ${place === "page" ? "text-[17px]" : "text-[15px]"}`}
        // The button is gone once pressed, so the keyboard moves on to the names it showed.
        tabIndex={showAll ? -1 : undefined}
        ref={showAll ? focusOnce : undefined}
      >
        <b className="font-semibold">Thanks</b> from{" "}
        {others === 0 ? (
          joinNames(named)
        ) : (
          <>
            {named.join(", ")} and{" "}
            <button type="button" onClick={() => setShowAll(true)} className={linkWordsClass}>
              {others.toLocaleString("en-US")} others
            </button>
          </>
        )}
      </p>
      <p className="mt-1 text-sm text-soft">Only you see this.</p>
    </div>
  );
}

function focusOnce(line: HTMLParagraphElement | null) {
  line?.focus({ preventScroll: true });
}
