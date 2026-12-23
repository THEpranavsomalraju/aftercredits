"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { Button } from "@/components/button";
import { DELETE_QUESTION, NOT_DELETED, PARTLY_DELETED, wordsOf } from "@/lib/logs/move-words";
import { mover, NOT_KNOWN_YET, type MoveStep } from "@/lib/logs/mover";

/** The steps that have something to press. */
const STEPS_WITH_BUTTONS: MoveStep["step"][] = ["ask", "stopped", "unread", "moved", "none-moved"];

type LeftHereCardProps = {
  state: MoveStep;
  onAdd: () => void;
  onNotMine: () => void;
  onDelete: () => void;
  onLeave: () => void;
  onStopAsking: () => void;
  className?: string;
};

/**
 * The card for logs a browser still holds from before accounts kept them. It draws a count, the newest watch day
 * and two separate questions, and never a title, a rating or a word of a review: the logs may be another person's.
 * It takes its step and its actions, and knows nothing about where the logs are (see lib/logs/mover.ts).
 */
export function LeftHereCard({ state, onAdd, onNotMine, onDelete, onLeave, onStopAsking, className = "" }: LeftHereCardProps) {
  const card = useRef<HTMLElement>(null);
  const step = state.step;
  const last = useRef(step);

  // A press can take away the button that was pressed. The keyboard then stays on the card, and not at the top of the
  // page. Only after a press: the card never takes the keyboard when it arrives.
  useEffect(() => {
    const pressed = STEPS_WITH_BUTTONS.includes(last.current);
    if (last.current === step) return;
    last.current = step;
    if (pressed && card.current && document.activeElement === document.body) card.current.focus();
  }, [step]);

  if (state.step === "none" || state.step === "wait") return null;
  const stopped = state.step === "stopped" || state.step === "unread";

  return (
    <section
      ref={card}
      tabIndex={-1}
      aria-label="Logs in this browser"
      className={`max-w-[760px] rounded-button border border-line p-4 ${className}`}
    >
      <p role={stopped ? "alert" : "status"} className="max-w-[60ch] text-soft tabular-nums">
        {wordsOf(state)}
      </p>

      {state.step === "ask" && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="quiet" onClick={onAdd}>
            {state.count === 1 ? "Add it to my account" : "Add them to my account"}
          </Button>
          <Button variant="outlined" onClick={onNotMine}>
            {state.count === 1 ? "It’s not mine" : "They’re not mine"}
          </Button>
        </div>
      )}

      {state.step === "moving" && state.of !== null && (
        <div
          role="progressbar"
          aria-label="Logs added to your account"
          aria-valuemin={0}
          aria-valuemax={state.of}
          aria-valuenow={state.done}
          className="mt-3 h-1.5 max-w-[560px] overflow-hidden rounded-xs bg-raised"
        >
          <div
            className="h-full bg-soft transition-[width] duration-150 ease-out motion-reduce:transition-none"
            style={{ width: `${(state.done / Math.max(state.of, 1)) * 100}%` }}
          />
        </div>
      )}

      {stopped && (
        <div className="mt-3">
          <Button variant="quiet" onClick={onAdd}>
            Try again
          </Button>
        </div>
      )}

      {/* Only when none of them can be added another day. Otherwise the card asks again on a later visit. */}
      {state.step === "none-moved" && state.notNow === 0 && (
        <div className="mt-3">
          <Button variant="outlined" onClick={onStopAsking}>
            Don’t ask again
          </Button>
        </div>
      )}

      {state.step === "moved" && (
        <>
          <p className="mt-3 max-w-[60ch]">{DELETE_QUESTION}</p>
          {state.failed && (
            <p role="alert" className="mt-2 max-w-[60ch] text-soft">
              {state.failed === "part" ? PARTLY_DELETED : NOT_DELETED}
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="quiet" onClick={onDelete} disabled={state.deleting}>
              Delete the copy
            </Button>
            <Button variant="outlined" onClick={onLeave} disabled={state.deleting}>
              Leave it
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

/** The card, for whoever is signed in. It shows only where the account keeps the log and this browser holds logs from before. */
export function LogsLeftHere({ className }: { className?: string }) {
  const state = useSyncExternalStore(mover.subscribe, mover.read, () => NOT_KNOWN_YET);
  return (
    <LeftHereCard
      state={state}
      onAdd={() => void mover.add()}
      onNotMine={mover.notMine}
      onDelete={() => void mover.remove()}
      onLeave={mover.leave}
      onStopAsking={mover.stopAsking}
      className={className}
    />
  );
}
