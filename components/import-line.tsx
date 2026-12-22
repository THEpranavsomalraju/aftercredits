"use client";

import Link from "next/link";
import { useState } from "react";
import { formatFilmCount } from "@/lib/format";
import { useImportedFilms } from "@/lib/import/use-import";

const quietLink =
  "cursor-pointer rounded-xs text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink";

/**
 * The quiet line on the profile about bringing films over from another place. Before one, it is the
 * way in. After one, it says how many films were brought over, and can undo the last import.
 */
export function ImportLine() {
  const { kept, latest, ready, undo } = useImportedFilms();
  // Undoing removes films, so it asks once before it does.
  const [asking, setAsking] = useState(false);

  // The kept films live in the browser, so the server and the first moment in the browser draw the plain link.
  if (!ready || !latest) {
    return (
      <p className="mt-2 text-sm text-soft">
        <Link href="/import" className={quietLink}>
          Bring your films from somewhere else
        </Link>
      </p>
    );
  }

  return (
    <p className="mt-2 flex flex-wrap items-baseline gap-x-4 text-sm text-soft tabular-nums">
      {asking ? (
        <>
          <span role="status">
            {/* A second import only adds films, so the last one can hold fewer than the total. */}
            Remove the {formatFilmCount(latest.count)} from your last import?
          </span>
          <button
            type="button"
            className={`${quietLink} min-h-11 sm:min-h-9`}
            onClick={() => {
              undo(latest.importId);
              setAsking(false);
            }}
          >
            Yes, remove them
          </button>
          <button type="button" className={`${quietLink} min-h-11 sm:min-h-9`} onClick={() => setAsking(false)}>
            Keep them
          </button>
        </>
      ) : (
        <>
          <span>{formatFilmCount(kept.length)} brought over, kept on this device for now.</span>
          <button type="button" className={`${quietLink} min-h-11 sm:min-h-9`} onClick={() => setAsking(true)}>
            Undo this import
          </button>
          <Link href="/import" className={quietLink}>
            Bring more
          </Link>
        </>
      )}
    </p>
  );
}
