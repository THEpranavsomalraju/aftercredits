"use client";

import Link from "next/link";
import { useState } from "react";
import { useImport } from "@/lib/import/use-import";
import type { ImportCounts } from "@/lib/import/whole";
import { stillToFind, undoneInWords, undoQuestion, UNDO_NOT_FINISHED, UNDO_NOT_STARTED } from "@/lib/import/words";

const quietLink =
  "cursor-pointer rounded-xs text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink";
// A link in this line is a full touch target on phones, like the buttons beside it.
const phoneHeight = "max-sm:inline-flex max-sm:min-h-11 max-sm:items-center";

/**
 * The quiet line on the profile about importing films. Before an import, it is
 * the way in. After one, it can undo the last
 * import, and points at the films that are still to find. It never counts "imported" films:
 * once they are in the log they are the person's films like any other.
 *
 * After an undo it says what was removed, and what was left and why (undoneInWords). `undone` is what the import
 * had here just before, and it is the caller's to keep: the section this line is in can have no other reason to
 * stay once the import is gone (components/import-place.tsx).
 */
export function ImportLine({ undone, onUndone }: { undone: ImportCounts | null; onUndone: (counts: ImportCounts | null) => void }) {
  const { aside, latest, ready, undo, logsKeptIn } = useImport();
  // Undoing removes things, so it asks once before it does.
  const [asking, setAsking] = useState(false);
  // An account answers a moment after the press. Until then the import is not called undone, and cannot be undone twice.
  const [undoing, setUndoing] = useState<"no" | "waiting" | "failed" | "not-started">("no");

  const toFind = ready && aside.length > 0 && (
    <Link href="/import" className={`${quietLink} ${phoneHeight}`}>
      {stillToFind(aside.length)}
    </Link>
  );

  // Said before anything else: the logs leave the screen at once, and they are not gone until the account says so.
  if (undoing === "waiting") {
    return (
      <p role="status" className="mt-2 text-sm text-soft">
        Undoing that import.
      </p>
    );
  }

  const result = undone && (
    <div role="status" className="mt-2 max-w-[60ch] space-y-1 text-sm text-soft tabular-nums">
      {undoneInWords(undone).map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  );

  // What was brought lives in the browser, so the server and the first moment in the browser draw the plain link.
  if (!ready || !latest) {
    return (
      <>
        {result}
        <p className="mt-2 flex flex-wrap items-baseline gap-x-4 text-sm text-soft tabular-nums">
          {undoing === "failed" && <span role="alert">{UNDO_NOT_FINISHED}</span>}
          {undoing === "not-started" && <span role="alert">{UNDO_NOT_STARTED}</span>}
          <Link href="/import" className={`${quietLink} ${phoneHeight}`}>
            Import your films
          </Link>
          {toFind}
        </p>
      </>
    );
  }

  return (
    <>
      {result}
      <p className="mt-2 flex flex-wrap items-baseline gap-x-4 text-sm text-soft tabular-nums">
        {undoing === "failed" && <span role="alert">{UNDO_NOT_FINISHED}</span>}
        {undoing === "not-started" && <span role="alert">{UNDO_NOT_STARTED}</span>}
        {asking ? (
          <>
            <span role="status">{undoQuestion(latest).question}</span>
            <button
              type="button"
              className={`${quietLink} min-h-11 sm:min-h-9`}
              onClick={() => {
                setAsking(false);
                onUndone(null);
                if (logsKeptIn === "account") setUndoing("waiting");
                void undo(latest.importId).then(({ came, had }) => {
                  // What the import had here just before the undo is what the undo removed and left.
                  if (came === "undone") onUndone(had ?? latest);
                  if (logsKeptIn !== "account" || came === "undone" || came === "someone-else") setUndoing("no");
                  else setUndoing(came === "not-started" ? "not-started" : "failed");
                });
              }}
            >
              {undoQuestion(latest).button}
            </button>
            <button type="button" className={`${quietLink} min-h-11 sm:min-h-9`} onClick={() => setAsking(false)}>
              Cancel
            </button>
          </>
        ) : (
          <>
            {toFind}
            <button type="button" className={`${quietLink} min-h-11 sm:min-h-9`} onClick={() => setAsking(true)}>
              Undo this import
            </button>
            <Link href="/import" className={`${quietLink} ${phoneHeight}`}>
              Import more
            </Link>
          </>
        )}
      </p>
    </>
  );
}
