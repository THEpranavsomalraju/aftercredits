"use client";

import Link from "next/link";
import { useState } from "react";
import { useImport } from "@/lib/import/use-import";
import { countsInWords, stillToFind } from "@/lib/import/words";

const quietLink =
  "cursor-pointer rounded-xs text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink";
// A link in this line is a full touch target on phones, like the buttons beside it.
const phoneHeight = "max-sm:inline-flex max-sm:min-h-11 max-sm:items-center";

/**
 * The quiet line on the profile about importing films. Before an import, it is
 * the way in. After one, it can undo the last
 * import, and points at the films that are still to find. It never counts "imported" films:
 * once they are in the log they are the person's films like any other.
 */
export function ImportLine() {
  const { aside, latest, ready, undo } = useImport();
  // Undoing removes things, so it asks once before it does.
  const [asking, setAsking] = useState(false);

  const toFind = ready && aside.length > 0 && (
    <Link href="/import" className={`${quietLink} ${phoneHeight}`}>
      {stillToFind(aside.length)}
    </Link>
  );

  // What was brought lives in the browser, so the server and the first moment in the browser draw the plain link.
  if (!ready || !latest) {
    return (
      <p className="mt-2 flex flex-wrap items-baseline gap-x-4 text-sm text-soft tabular-nums">
        <Link href="/import" className={`${quietLink} ${phoneHeight}`}>
          Import your films
        </Link>
        {toFind}
      </p>
    );
  }

  return (
    <p className="mt-2 flex flex-wrap items-baseline gap-x-4 text-sm text-soft tabular-nums">
      {asking ? (
        <>
          <span role="status">Remove the {countsInWords(latest)} your last import added?</span>
          <button
            type="button"
            className={`${quietLink} min-h-11 sm:min-h-9`}
            onClick={() => {
              undo(latest.importId);
              setAsking(false);
            }}
          >
            Remove them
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
  );
}
