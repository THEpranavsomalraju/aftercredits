"use client";

import Link from "next/link";
import { useState } from "react";
import { buttonClass } from "@/components/button";
import { ImportLine } from "@/components/import-line";
import { sectionClass } from "@/components/profile-parts";
import { importPlace, type ImportPlace } from "@/lib/import/place";
import { useImport } from "@/lib/import/use-import";
import type { ImportCounts } from "@/lib/import/whole";
import { useMyLogs } from "@/lib/logs/use-my-logs";

// Where the profile says anything about importing. A person with no films, or who has never imported, gets the
// invitation first, at the top of the profile's sections. Once an import is on record, the line that undoes it
// and imports more is on the Account screen (/profile/account). Which it is: importPlace in lib/import/place.ts.

/**
 * Both places, or null while it is not known: the logs are read in the browser, a moment after the page is drawn.
 * `recorded` is the account's answer to "has this person imported", from the server (lib/import/recorded.ts).
 */
function useImportPlace(recorded: boolean | null): (ImportPlace & { ownLogs: number }) | null {
  const { logs, own, ready, keptIn } = useMyLogs();
  const { latest, ready: importRead } = useImport();
  if (!ready || !importRead) return null;
  const ownLogs = own ? logs.length : 0;
  const accountLogFromImport = keptIn === "account" && own && logs.some((log) => log.importId !== undefined);
  return { ...importPlace({ recorded, ownLogs, accountLogFromImport, undoable: latest !== null }), ownLogs };
}

/** The invitation to import, first among the profile's sections. It only leads to the import screen. */
export function ImportFirst({ recorded }: { recorded: boolean | null }) {
  const place = useImportPlace(recorded);
  if (!place?.first) return null;

  return (
    <section aria-label="Import your films" className={`${sectionClass} flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-button border border-line p-4`}>
      <p className="text-soft">Already keep a log somewhere else?</p>
      {/* The main button for a person with nothing here yet. Quieter once they have films of their own. */}
      <Link href="/import" className={buttonClass(place.ownLogs === 0 ? "white" : "quiet")}>
        Import your films
      </Link>
    </section>
  );
}

/**
 * The line that undoes the last import and imports more, on the Account screen. When the logs could not be read
 * nothing is known about the person's films, so the line stays here, where it draws the plain way in.
 *
 * An undo can leave a person with no films, and then nothing else keeps this section here. It stays while it
 * has an undo's result to say, so an undo never ends in silence.
 */
export function ImportLast({ recorded }: { recorded: boolean | null }) {
  const { failed } = useMyLogs();
  const place = useImportPlace(recorded);
  const [undone, setUndone] = useState<ImportCounts | null>(null);
  if (!failed && !place?.last && !undone) return null;

  return (
    <section aria-labelledby="import" className="mt-10">
      <h3 id="import" className="text-xl leading-tight font-semibold">
        Import
      </h3>
      <ImportLine undone={undone} onUndone={setUndone} />
    </section>
  );
}
