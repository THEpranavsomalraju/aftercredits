"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Button, buttonClass } from "@/components/button";
import { ImportStatsView } from "@/components/import-stats";
import { UnmatchedFilm, type Fix } from "@/components/import-unmatched";
import { IMPORT_KEPT_FILMS_MAX, IMPORT_MATCH_CHUNK_SIZE, IMPORT_TITLE_MAX_CHARS } from "@/lib/config";
import { formatCount, formatFilmCount } from "@/lib/format";
import { matchImportedFilms, type MatchChunkResult } from "@/lib/import/actions";
import type { MatchedFilm } from "@/lib/import/match";
import { filmsToKeep, type KeepResult } from "@/lib/import/model";
import { problemWithFile, readExport } from "@/lib/import/read";
import { importStats, type ImportStats } from "@/lib/import/stats";
import { isKeptOnDevice } from "@/lib/import/store";
import { useImportedFilms } from "@/lib/import/use-import";
import { ImportError, type ParsedExport } from "@/lib/letterboxd/parse";

const quietLink =
  "cursor-pointer rounded-xs text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink";

/** An export that has been read, and what it says on its own. */
type Loaded = { parsed: ParsedExport; stats: ImportStats };

/** Where matching the films to TMDB has got to. */
type Matching =
  | { status: "running" }
  | { status: "done" }
  /** It stopped before the end. `canRetry` is true when trying again might work. */
  | { status: "stopped"; message: string; canRetry: boolean };

/** What happened when the person pressed the main button. */
type Outcome = KeepResult & { importId: string; onDevice: boolean; undone: boolean };

/**
 * The import screen. A person picks their Letterboxd export, sees what is in it,
 * watches its films get matched, sorts out the ones that were not found, and only
 * then decides to keep them. The zip is read here in the browser and never uploaded:
 * only titles and years are sent, to find each film.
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
  async function matchFrom(films: ParsedExport["films"], start: number, picked: number) {
    setMatching({ status: "running" });
    for (let at = start; at < films.length; at += IMPORT_MATCH_CHUNK_SIZE) {
      const chunk = films
        .slice(at, at + IMPORT_MATCH_CHUNK_SIZE)
        .map((film) => ({ title: film.title.slice(0, IMPORT_TITLE_MAX_CHARS), year: film.year }));

      let result: MatchChunkResult;
      try {
        result = await matchImportedFilms(chunk);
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

    const wrong = problemWithFile(file);
    if (wrong) {
      setProblem(wrong);
      return;
    }

    setProblem("");
    setReading(true);
    try {
      const parsed = readExport(new Uint8Array(await file.arrayBuffer()));
      if (pick.current !== picked) return;
      setLoaded({ parsed, stats: importStats(parsed) });
      void matchFrom(parsed.films, 0, picked);
    } catch (error) {
      if (pick.current !== picked) return;
      setProblem(error instanceof ImportError ? error.message : "That file could not be read. Choose it again.");
    } finally {
      if (pick.current === picked) setReading(false);
    }
  }

  const films = loaded?.parsed.films ?? [];
  // For every film checked so far: the film the person chose, or the one that was found, or null to leave it out.
  const chosen = matches.map((match, index) => {
    const fix = fixes[index];
    if (fix === "skipped") return null;
    return fix ?? match;
  });
  const unmatched = matches.flatMap((match, index) => (match === null ? [index] : []));
  const undecided = unmatched.filter((index) => fixes[index] === undefined).length;
  const toKeep = loaded ? filmsToKeep(loaded.parsed, chosen) : [];
  const leftOut = matches.length - chosen.filter(Boolean).length;

  function keepThem() {
    const importId = crypto.randomUUID();
    const result = keep(toKeep, importId);
    setOutcome({ ...result, importId, onDevice: isKeptOnDevice(), undone: false });
  }

  return (
    <main className="mx-auto w-full max-w-[760px] px-4 pt-7 pb-16">
      <h1 className="text-4xl leading-tight font-bold tracking-tight">Bring your films from Letterboxd</h1>

      {outcome ? (
        <Kept
          outcome={outcome}
          onUndo={() => {
            undo(outcome.importId);
            setOutcome({ ...outcome, undone: true });
          }}
        />
      ) : (
        <>
          {!loaded && (
            <div className="mt-2.5 grid max-w-[60ch] gap-2 text-soft">
              <p>
                Letterboxd lets you download everything you have logged as one zip file. On their site, open Settings, then
                Data, then Export your data.
              </p>
              <p>
                Choose that file here. It is read on this device, and only film titles and years are sent to find each film.
                Nothing is kept until you say so.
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
              {loaded ? "Choose a different file" : "Choose your export"}
              <input type="file" accept=".zip,application/zip" onChange={onFile} disabled={reading} className="sr-only" />
            </label>
            {reading && <p className="text-soft">Reading your export</p>}
          </div>

          <p role="alert" className="mt-3 max-w-[60ch] empty:hidden">
            {problem}
          </p>

          {loaded && (
            <>
              <ImportStatsView stats={loaded.stats} />

              {loaded.parsed.warnings.length > 0 && (
                <ul className="mt-4 grid max-w-[60ch] gap-1 text-sm text-soft">
                  {loaded.parsed.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              )}

              <section aria-labelledby="import-matching" className="mt-10">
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
                      <Button variant="quiet" className="mt-3" onClick={() => void matchFrom(films, matches.length, pick.current)}>
                        Try again
                      </Button>
                    ) : (
                      <p className="mt-1 text-soft">The numbers above come from your export alone, so they are still right.</p>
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
                  <p className="max-w-[60ch] tabular-nums">
                    {toKeep.length === 0 ? "None of these films were found, so there is nothing to keep." : keepLine(toKeep.length, leftOut)}
                  </p>
                  <p className="mt-1 text-sm text-soft">Nothing is kept until you press the button.</p>
                  <Button className="mt-4" disabled={toKeep.length === 0} onClick={keepThem}>
                    Keep these films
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
        <p role="status">That import is undone. None of its films are kept.</p>
        <p className="mt-5">
          <Link href="/profile" className={quietLink}>
            Back to your profile
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className="mt-4 max-w-[60ch]">
      <p role="status" className="text-xl leading-snug font-semibold tabular-nums">
        {outcome.added === 0 ? "These films are here already. Nothing new was added." : `Kept ${formatFilmCount(outcome.added)}.`}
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
        {outcome.added > 0 &&
          (outcome.onDevice ? (
            <p>Kept on this device for now.</p>
          ) : (
            <p>This browser would not store them, so they are only here until you close this page.</p>
          ))}
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2">
        {outcome.added > 0 && (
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
