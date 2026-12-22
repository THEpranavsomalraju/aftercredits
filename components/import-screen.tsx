"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Button, buttonClass } from "@/components/button";
import { ImportStatsView } from "@/components/import-stats";
import { UnmatchedFilm, type Fix } from "@/components/import-unmatched";
import { APP_NAME, IMPORT_KEPT_FILMS_MAX, IMPORT_MATCH_CHUNK_SIZE } from "@/lib/config";
import { formatCount, formatFilmCount } from "@/lib/format";
import type { MatchChunkResult } from "@/lib/import/actions";
import type { MatchedFilm } from "@/lib/import/match";
import { filmsToKeep, type KeepResult } from "@/lib/import/model";
import { problemWithChosenFile, readChosenFile } from "@/lib/import/sources/detect";
import { withLogDetails } from "@/lib/import/sources/halation";
import { matchSourceChunk } from "@/lib/import/sources/match";
import { restoreExtras, restoredAnything, undoRestore, type Restored } from "@/lib/import/sources/restore";
import type { ChosenFile, SourceFilm } from "@/lib/import/sources/types";
import { importStats, type ImportStats } from "@/lib/import/stats";
import { isKeptOnDevice } from "@/lib/import/store";
import { useImportedFilms } from "@/lib/import/use-import";
import { ImportError } from "@/lib/letterboxd/parse";

const quietLink =
  "cursor-pointer rounded-xs text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink";

/** A file that has been read, and what it says on its own. `source` is which kind of file it was and what else it holds. */
type Loaded = { parsed: ChosenFile["parsed"]; stats: ImportStats; source: ChosenFile };

/** Where matching the films to TMDB has got to. */
type Matching =
  | { status: "running" }
  | { status: "done" }
  /** It stopped before the end. `canRetry` is true when trying again might work. */
  | { status: "stopped"; message: string; canRetry: boolean };

/** What happened when the person pressed the main button. */
type Outcome = KeepResult & {
  importId: string;
  onDevice: boolean;
  undone: boolean;
  /** What came back besides films, from our own download. Null for every other kind of file. */
  restored: Restored | null;
};

/**
 * The import screen. A person picks a file of their films, sees what is in it,
 * watches its films get matched, sorts out the ones that were not found, and only
 * then decides to keep them. The file is read here in the browser and never uploaded:
 * only titles, years and IMDb ids are sent, to find each film. What kind of file it is
 * gets worked out in lib/import/sources/detect.ts, and the person is never asked.
 */
export function ImportScreen() {
  const { keep, undo } = useImportedFilms();
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState("");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  // One entry per film checked so far, in the export's order. Null is a film that was not found.
  const [matches, setMatches] = useState<(MatchedFilm | null)[]>([]);
  const [matching, setMatching] = useState<Matching>({ status: "running" });
  // What the person decided about films that were not found, by the film's place in the export.
  const [fixes, setFixes] = useState<Record<number, Fix>>({});
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  // Counts the files picked. Matching checks it after every answer, and stops when another file has been picked since.
  const pick = useRef(0);
  useEffect(() => {
    const picks = pick;
    // Leaving the page counts as picking something else, so matching stops asking.
    return () => {
      picks.current++;
    };
  }, []);

  /** Matches the export's films from `start` on, a few at a time, one request after another. */
  async function matchFrom(source: ChosenFile, start: number, picked: number) {
    const films: SourceFilm[] = source.parsed.films;
    setMatching({ status: "running" });
    for (let at = start; at < films.length; at += IMPORT_MATCH_CHUNK_SIZE) {
      const chunk = films.slice(at, at + IMPORT_MATCH_CHUNK_SIZE);

      let result: MatchChunkResult;
      try {
        // Our own download carries its films' ids, so it can be put back even when nothing can be looked up.
        result = await matchSourceChunk(chunk, source.kind === "halation" ? "leave-out" : "stop");
      } catch {
        result = { ok: false, reason: "failed", message: "Matching stopped because the connection dropped. Try again." };
      }
      if (pick.current !== picked) return;

      if (!result.ok) {
        setMatching({ status: "stopped", message: result.message, canRetry: result.reason === "failed" });
        return;
      }
      const found = result.matches;
      setMatches((before) => [...before, ...found]);
    }
    setMatching({ status: "done" });
  }

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Cleared, so picking the same file again after an error still counts as a change.
    event.target.value = "";
    if (!file) return;

    const picked = ++pick.current;
    setLoaded(null);
    setMatches([]);
    setFixes({});
    setOutcome(null);

    const wrong = problemWithChosenFile(file);
    if (wrong) {
      setProblem(wrong);
      return;
    }

    setProblem("");
    setReading(true);
    try {
      const source = readChosenFile(new Uint8Array(await file.arrayBuffer()));
      if (pick.current !== picked) return;
      setLoaded({ parsed: source.parsed, stats: importStats(source.parsed), source });
      void matchFrom(source, 0, picked);
    } catch (error) {
      if (pick.current !== picked) return;
      setProblem(error instanceof ImportError ? error.message : "That file could not be read. Choose it again.");
    } finally {
      if (pick.current === picked) setReading(false);
    }
  }

  const films: SourceFilm[] = loaded?.parsed.films ?? [];
  const extras = loaded?.source.extras;
  // For every film checked so far: the film the person chose, or the one that was found, or null to leave it out.
  const chosen = matches.map((match, index) => {
    const fix = fixes[index];
    if (fix === "skipped") return null;
    return fix ?? match;
  });
  const unmatched = matches.flatMap((match, index) => (match === null ? [index] : []));
  const undecided = unmatched.filter((index) => fixes[index] === undefined).length;
  const toKeep = loaded ? withLogDetails(filmsToKeep(loaded.parsed, chosen), films, chosen) : [];
  const leftOut = matches.length - chosen.filter(Boolean).length;

  function keepThem() {
    const importId = crypto.randomUUID();
    const result = keep(toKeep, importId);
    const restored = extras ? restoreExtras(extras) : null;
    setOutcome({ ...result, importId, onDevice: isKeptOnDevice(), undone: false, restored });
  }

  return (
    <main className="mx-auto w-full max-w-[760px] px-4 pt-7 pb-16">
      <h1 className="text-4xl leading-tight font-bold tracking-tight">Bring your films with you</h1>

      {outcome ? (
        <Kept
          outcome={outcome}
          onUndo={() => {
            undo(outcome.importId);
            if (outcome.restored) undoRestore(outcome.restored);
            setOutcome({ ...outcome, undone: true });
          }}
        />
      ) : (
        <>
          {!loaded && (
            <div className="mt-2.5 grid max-w-[60ch] gap-2 text-soft">
              <p>
                Choose the file of your films from wherever you kept them: the export zip from Letterboxd, your ratings file
                from IMDb, a download from {APP_NAME}, or any spreadsheet saved as CSV with a column of titles. We work out
                which it is.
              </p>
              <p>
                On Letterboxd, open Settings, then Data, then Export your data. On IMDb, open Your ratings and choose Export.
              </p>
              <p>
                The file is read on this device. Only film titles, years and IMDb ids are sent, to find each film. Nothing
                is kept until you say so.
              </p>
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2">
            <label
              className={
                loaded
                  ? `${quietLink} has-focus-visible:outline-2 has-focus-visible:outline-offset-3 has-focus-visible:outline-accent`
                  : `${buttonClass("white")} has-focus-visible:outline-2 has-focus-visible:outline-offset-3 has-focus-visible:outline-accent ${reading ? "pointer-events-none opacity-40" : ""}`
              }
            >
              {loaded ? "Choose a different file" : "Choose a file"}
              <input type="file" accept=".zip,.csv,.json,application/zip,text/csv,application/json" onChange={onFile} disabled={reading} className="sr-only" />
            </label>
            {reading && <p className="text-soft">Reading your file</p>}
          </div>

          <p role="alert" className="mt-3 max-w-[60ch] empty:hidden">
            {problem}
          </p>

          {loaded && (
            <>
              <div className="mt-6 grid max-w-[60ch] gap-1">
                {loaded.source.about.map((line, index) => (
                  <p key={line} className={index === 0 ? "" : "text-soft"}>
                    {line}
                  </p>
                ))}
              </div>

              {films.length > 0 && <ImportStatsView stats={loaded.stats} />}

              {loaded.parsed.warnings.length > 0 && (
                <ul className="mt-4 grid max-w-[60ch] gap-1 text-sm text-soft">
                  {loaded.parsed.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              )}

              <section aria-labelledby="import-matching" className="mt-10" hidden={films.length === 0}>
                <h2 id="import-matching" className="text-xl leading-tight font-semibold">
                  Finding your films
                </h2>
                {/* When matching could not start at all, the line below says so and a bar at nothing adds nothing. */}
                {(matching.status !== "stopped" || matches.length > 0) && (
                  <MatchProgress checked={matches.length} total={films.length} found={matches.length - unmatched.length} matching={matching} />
                )}
                {matching.status === "stopped" && (
                  <div className="mt-3 max-w-[60ch]">
                    <p role="alert">{matching.message}</p>
                    {matching.canRetry ? (
                      <Button variant="quiet" className="mt-3" onClick={() => void matchFrom(loaded.source, matches.length, pick.current)}>
                        Try again
                      </Button>
                    ) : (
                      <p className="mt-1 text-soft">The numbers above come from your file alone, so they are still right.</p>
                    )}
                  </div>
                )}
              </section>

              {unmatched.length > 0 && (
                <section aria-labelledby="import-unmatched" className="mt-10">
                  <h2 id="import-unmatched" className="text-xl leading-tight font-semibold tabular-nums">
                    {unmatched.length === 1 ? "1 film we could not find" : `${formatCount(unmatched.length)} films we could not find`}
                  </h2>
                  <p className="mt-1 max-w-[60ch] text-soft">
                    Find each one yourself, or skip it. A film you leave as it is will not be kept.
                    {undecided < unmatched.length && ` ${formatCount(undecided)} still to look at.`}
                  </p>
                  <ul className="mt-3 border-t border-line">
                    {unmatched.map((index) => (
                      <UnmatchedFilm
                        key={index}
                        film={films[index]}
                        fix={fixes[index]}
                        onFix={(fix) =>
                          setFixes((before) => {
                            const after = { ...before };
                            if (fix === undefined) delete after[index];
                            else after[index] = fix;
                            return after;
                          })
                        }
                      />
                    ))}
                  </ul>
                </section>
              )}

              {matching.status === "done" && (
                <section aria-label="Keep these films" className="mt-10">
                  {(films.length > 0 || !extras) && (
                    <p className="max-w-[60ch] tabular-nums">
                      {toKeep.length === 0 ? "None of these films were found, so there is nothing to keep." : keepLine(toKeep.length, leftOut)}
                    </p>
                  )}
                  <p className="mt-1 text-sm text-soft">Nothing is kept until you press the button.</p>
                  <Button className="mt-4" disabled={toKeep.length === 0 && !extras} onClick={keepThem}>
                    {toKeep.length === 0 && extras ? "Put these back" : "Keep these films"}
                  </Button>
                </section>
              )}
            </>
          )}
        </>
      )}
    </main>
  );
}

/** "37 films are ready to keep. 3 films will be left out." */
function keepLine(keeping: number, leftOut: number): string {
  const ready = keeping === 1 ? "1 film is ready to keep." : `${formatCount(keeping)} films are ready to keep.`;
  if (leftOut === 0) return ready;
  return `${ready} ${leftOut === 1 ? "1 film" : `${formatCount(leftOut)} films`} will be left out.`;
}

type MatchProgressProps = { checked: number; total: number; found: number; matching: Matching };

/** How far matching has got: a plain bar while it runs, and one line when it is done. */
function MatchProgress({ checked, total, found, matching }: MatchProgressProps) {
  if (matching.status === "done") {
    return (
      <p role="status" className="mt-2 tabular-nums">
        Matched {formatCount(found)} of {formatFilmCount(total)}.
      </p>
    );
  }

  return (
    <div className="mt-2 max-w-[560px]">
      <p className="text-soft tabular-nums">
        {matching.status === "running" ? "Matching" : "Matched"} {formatCount(checked)} of {formatCount(total)}
      </p>
      <div
        role="progressbar"
        aria-label="Films matched"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={checked}
        className="mt-2 h-1.5 overflow-hidden rounded-xs bg-raised"
      >
        <div className="h-full bg-soft transition-[width] duration-150 ease-out" style={{ width: `${(checked / Math.max(total, 1)) * 100}%` }} />
      </div>
    </div>
  );
}

/** After the main button: how many films were kept, and a way to take them back. */
function Kept({ outcome, onUndo }: { outcome: Outcome; onUndo: () => void }) {
  if (outcome.undone) {
    return (
      <div className="mt-4 max-w-[60ch]">
        <p role="status">
          {outcome.restored && restoredAnything(outcome.restored)
            ? "That import is undone. None of its films are kept, and what it put back in Want to watch and your lists is taken out again."
            : "That import is undone. None of its films are kept."}
        </p>
        <p className="mt-5">
          <Link href="/profile" className={quietLink}>
            Back to your profile
          </Link>
        </p>
      </div>
    );
  }

  const putBack = outcome.restored !== null && restoredAnything(outcome.restored);

  return (
    <div className="mt-4 max-w-[60ch]">
      <p role="status" className="text-xl leading-snug font-semibold tabular-nums">
        {outcome.added > 0
          ? `Kept ${formatFilmCount(outcome.added)}.`
          : putBack
            ? "Your lists and saved films are back."
            : outcome.restored
              ? "All of this is here already. Nothing new was added."
              : "These films are here already. Nothing new was added."}
      </p>
      <div className="mt-1 grid gap-1 text-soft tabular-nums">
        {outcome.added > 0 && outcome.alreadyKept > 0 && (
          <p>
            {outcome.alreadyKept === 1 ? "1 more was here already, so it was" : `${formatCount(outcome.alreadyKept)} more were here already, so they were`}{" "}
            left as {outcome.alreadyKept === 1 ? "it is" : "they are"}.
          </p>
        )}
        {outcome.noRoom > 0 && (
          <p>
            {formatFilmCount(outcome.noRoom)} did not fit. Up to {formatCount(IMPORT_KEPT_FILMS_MAX)} imported films can be kept for now.
          </p>
        )}
        {outcome.restored && restoredLines(outcome.restored).map((line) => <p key={line}>{line}</p>)}
        {outcome.added > 0 &&
          (outcome.onDevice ? (
            <p>Kept on this device for now.</p>
          ) : (
            <p>This browser would not store them, so they are only here until you close this page.</p>
          ))}
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2">
        {(outcome.added > 0 || putBack) && (
          <Button variant="quiet" onClick={onUndo}>
            Undo this import
          </Button>
        )}
        <Link href="/profile" className={quietLink}>
          Back to your profile
        </Link>
      </div>
    </div>
  );
}

/** What came back besides films, one sentence each: "2 films are back in Want to watch." */
function restoredLines(restored: Restored): string[] {
  const lines: string[] = [];
  const saved = restored.saved.added.length;
  const lists = restored.lists.addedLists.length;
  const films = restored.lists.addedFilms.length;

  if (saved > 0) lines.push(`${formatFilmCount(saved)} ${saved === 1 ? "is" : "are"} back in Want to watch.`);
  if (lists > 0) lines.push(lists === 1 ? "1 list is back." : `${formatCount(lists)} lists are back.`);
  if (films > 0) lines.push(`${formatFilmCount(films)} ${films === 1 ? "was" : "were"} added to lists you already had.`);
  if (restored.saved.noRoom > 0) lines.push(`${formatFilmCount(restored.saved.noRoom)} did not fit in Want to watch, which is full.`);
  if (restored.lists.noRoom > 0) {
    lines.push(
      restored.lists.noRoom === 1
        ? "1 list did not fit, because you have as many lists as you can make."
        : `${formatCount(restored.lists.noRoom)} lists did not fit, because you have as many lists as you can make.`,
    );
  }
  return lines;
}
