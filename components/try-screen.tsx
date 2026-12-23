"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { buttonClass } from "@/components/button";
import { ImportDropTarget } from "@/components/import-drop-target";
import { ImportStatsView } from "@/components/import-stats";
import { APP_NAME, GUESS_MIN_RATINGS, IMPORT_HELD_MAX_AGE_MS, TASTE_READ_LOOKUP_MAX, TASTE_SCORE_SHOWN } from "@/lib/config";
import { FILES_TAKEN, UNZIPPED_HINT } from "@/lib/import/words";
import { clearHeld, clearStaleHeld, holdFile, type HoldResult } from "@/lib/import/held-store";
import { readPicked } from "@/lib/import/sources/detect";
import type { ChosenFile } from "@/lib/import/sources/types";
import { importStats, type ImportStats } from "@/lib/import/stats";
import { useFileDrop } from "@/lib/import/use-file-drop";
import { ImportError } from "@/lib/letterboxd/parse";

/** Letterboxd's own page for downloading an export. We only link to it: the person presses the button there themselves. */
const EXPORT_PAGE = "https://letterboxd.com/settings/data/";

/** Where the main button leads: the join page, which sends the person on to the import screen once they are signed in. */
const SIGN_IN = `/join?next=${encodeURIComponent("/import")}`;

/** What leaves the browser, said before a file is chosen. */
const WHAT_IS_SENT = `Your file is read in this browser. Only the titles and years of up to ${TASTE_READ_LOOKUP_MAX} of your films are sent, to find their posters and public ratings.`;

/** The same promise as "Reviews aren’t a popularity contest" on the promises page. Change both together. */
const HOW_REVIEWS_ARE_ORDERED =
  "Reviews aren’t a popularity contest. A film’s reviews come first from people you follow, then from taste closest to yours.";

const quietLink =
  "cursor-pointer rounded-xs text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink";

const focusRing = "has-focus-visible:outline-2 has-focus-visible:outline-offset-3 has-focus-visible:outline-accent";

/** A file that has been read, and whether it could be held for after sign-in. Null while that is still being found out. */
type Loaded = { source: ChosenFile; stats: ImportStats; hold: HoldResult | null };

/** What the person is told about choosing the file again, by how holding it went. */
function holdLine(hold: HoldResult): string {
  if (hold === "held") {
    const minutes = Math.round(IMPORT_HELD_MAX_AGE_MS / 60_000);
    const howLong = minutes === 60 ? "an hour" : `${minutes} minutes`;
    return `Kept in this browser for ${howLong}, for when you sign in.`;
  }
  if (hold === "too-big") return "This file is too big to keep here. You’ll choose it again after signing in.";
  return "This browser wouldn’t keep your file. You’ll choose it again after signing in.";
}

/**
 * The public screen. A visitor with no account chooses or drops the same kinds of file the
 * import screen takes, read the same way (readPicked), and sees their history at once.
 *
 * ONE THING HERE TALKS TO OUR SERVER, AND NOTHING ELSE MAY. The file is read in the browser, the
 * figures are worked out in the browser, and what was read is held in the browser
 * (lib/import/held-store.ts) so the import screen can take it up after sign-in. The one thing
 * is the taste read's lookup (lib/import/taste-actions.ts): the titles and years of at most
 * TASTE_READ_LOOKUP_MAX films, to find their posters and public averages. The page says so
 * before a file is chosen. Finding every film needs sign-in and stays off this screen.
 */
export function TryScreen() {
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState("");
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  // Counts the files picked, so a slow read of an earlier file never replaces a later one.
  const pick = useRef(0);

  // A copy left from an earlier visit that is too old to use is thrown away. A fresh one is
  // left alone: the person may have come back here from the join page.
  useEffect(() => {
    void clearStaleHeld();
  }, []);

  /** Reads what the person chose or dropped, shows what it says, and holds it for after sign-in. */
  async function take(read: Promise<ChosenFile>) {
    const picked = ++pick.current;
    setLoaded(null);
    setProblem("");
    setReading(true);
    // The file held before goes as soon as another is chosen, so a file that fails to read never leaves an older one behind it.
    const cleared = clearHeld();
    try {
      const source = await read;
      if (pick.current !== picked) return;
      setLoaded({ source, stats: importStats(source.whole), hold: null });
      setReading(false);
      await cleared;
      if (pick.current !== picked) return;
      const hold = await holdFile(source);
      if (pick.current !== picked) return;
      setLoaded((before) => before && { ...before, hold });
    } catch (error) {
      if (pick.current !== picked) return;
      setProblem(error instanceof ImportError ? error.message : "The file didn’t open. Choose it again.");
    } finally {
      if (pick.current === picked) setReading(false);
    }
  }

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    // Cleared, so picking the same file again after an error still counts as a change.
    event.target.value = "";
    if (files.length > 0) void take(readPicked(files.map((file) => ({ path: file.name, file }))));
  }

  const dragging = useFileDrop((files) => {
    if (!reading) void take(files.then(readPicked));
  });

  const extras = loaded?.source.extras;

  return (
    <main className="mx-auto w-full max-w-[760px] flex-1 px-4 py-11">
      <p className="text-xl font-bold tracking-tight">
        {/* Prefetching is off on this screen's links, so nothing is asked of the server until the person presses one. */}
        <Link href="/join" prefetch={false} className="tap-room hover:underline">
          {APP_NAME}
        </Link>
      </p>

      <h1 className="mt-10 text-4xl leading-tight font-bold tracking-tight text-balance">See your film history</h1>

      {/* Once a file is read, the words about choosing one give way to what it says. */}
      {!loaded && (
        <div className="mt-4 grid max-w-[60ch] gap-2 text-soft">
          <p>{FILES_TAKEN} No account needed.</p>
          <p>{UNZIPPED_HINT}</p>
          <p>{WHAT_IS_SENT}</p>
        </div>
      )}

      <div
        className={
          loaded ? "mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm text-soft" : "mt-5 flex flex-wrap items-center gap-x-5 gap-y-2"
        }
      >
        {loaded && <p>{loaded.source.about[0]}</p>}
        <label
          className={
            loaded
              ? `${quietLink} tap-room ${focusRing}`
              : `${buttonClass("white")} ${focusRing} ${reading ? "pointer-events-none opacity-40" : ""}`
          }
        >
          {loaded ? "Choose a different file" : "Choose a file"}
          <input
            type="file"
            multiple
            accept=".zip,.csv,.json,application/zip,text/csv,application/json"
            onChange={onFile}
            disabled={reading}
            className="sr-only"
          />
        </label>
        {!loaded && !reading && (
          <a href={EXPORT_PAGE} target="_blank" rel="noopener noreferrer" className={`${quietLink} inline-flex min-h-11 items-center`}>
            Open Letterboxd&rsquo;s export page<span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
        {reading && <p className="text-soft">Reading your file</p>}
      </div>

      <p role="alert" className="mt-3 max-w-[60ch] empty:hidden">
        {problem}
      </p>

      {loaded && (
        <>
          {/* Whatever else there is to say about how the file was read. Most files have only the one line above. */}
          {loaded.source.about.length > 1 && (
            <div className="mt-2 grid max-w-[60ch] gap-1 text-sm text-soft">
              {loaded.source.about.slice(1).map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          )}

          <ImportStatsView
            whole={loaded.source.whole}
            stats={loaded.stats}
            asTheyWere={loaded.source.kind === "halation"}
            wanted={loaded.source.whole.wanted.length + (extras?.wantToWatch.length ?? 0)}
            lists={loaded.source.whole.lists.length + (extras?.lists.length ?? 0)}
            footer={
              loaded.source.whole.warnings.length > 0 && (
                <div className="mt-8 grid max-w-[60ch] gap-1 text-sm text-soft">
                  {loaded.source.whole.warnings.map((warning) => (
                    <p key={warning}>{warning}</p>
                  ))}
                </div>
              )
            }
          >
            <section aria-label="Keep these films" className="mt-10 max-w-[60ch]">
              <p>
                Keep these films as your log, with your ratings, dates and reviews.
                {/* Said only while the site does make that guess (the Your taste score). */}
                {TASTE_SCORE_SHOWN && (
                  <>
                    {" "}
                    With {GUESS_MIN_RATINGS} rated films, {APP_NAME} guesses what you’ll give a film you haven’t seen.
                  </>
                )}
              </p>
              <Link href={SIGN_IN} prefetch={false} className={`${buttonClass("white")} mt-4`}>
                Sign in to keep these films
              </Link>
              <p role="status" className="mt-3 text-sm text-soft empty:hidden">
                {loaded.hold ? holdLine(loaded.hold) : ""}
              </p>
              <p className="mt-3 text-sm text-soft">{HOW_REVIEWS_ARE_ORDERED}</p>
              <p className="mt-2 text-sm text-soft">
                <Link href="/promises" prefetch={false} className={`${quietLink} inline-flex min-h-11 items-center`}>
                  What you can count on
                </Link>
              </p>
            </section>
          </ImportStatsView>
        </>
      )}

      {dragging && <ImportDropTarget />}
    </main>
  );
}
