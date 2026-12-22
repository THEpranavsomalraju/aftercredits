"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useRef, useState, type ChangeEvent } from "react";
import { Button, buttonClass } from "@/components/button";
import { ImportAside } from "@/components/import-aside";
import { ImportStatsView } from "@/components/import-stats";
import { UnmatchedFilm, type Fix } from "@/components/import-unmatched";
import { APP_NAME, IMPORT_MATCH_CHUNK_SIZE } from "@/lib/config";
import { formatCount } from "@/lib/format";
import type { MatchChunkResult } from "@/lib/import/actions";
import { carriesFiles, droppedFiles } from "@/lib/import/drop";
import { filmsToMatch, type PickedFile } from "@/lib/import/files";
import type { MatchedFilm } from "@/lib/import/match";
import { filmsToKeep } from "@/lib/import/model";
import { readPicked } from "@/lib/import/sources/detect";
import { matchSourceChunk } from "@/lib/import/sources/match";
import type { ChosenFile, SourceFilm } from "@/lib/import/sources/types";
import { importStats, type ImportStats } from "@/lib/import/stats";
import { isKeptOnDevice } from "@/lib/import/store";
import { useImportedFilms } from "@/lib/import/use-import";
import type { KeepSummary } from "@/lib/import/whole";
import { countsInWords, summaryInWords } from "@/lib/import/words";
import { filmKey, type NamedFilm } from "@/lib/letterboxd/extras";
import { ImportError } from "@/lib/letterboxd/parse";

/** Letterboxd's own page for downloading an export. We only link to it: the person presses the button there themselves. */
const EXPORT_PAGE = "https://letterboxd.com/settings/data/";

const quietLink =
  "cursor-pointer rounded-xs text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink";

/** A film that needs finding, with whatever its file knows that helps: an IMDb id, or the TMDB film it already is. */
type FilmToFind = NamedFilm & Pick<SourceFilm, "imdbId" | "known">;

/** A file that has been read, what it says on its own, and every film in it that needs finding. */
type Loaded = {
  /** Which kind of file it was, and what else it holds. */
  source: ChosenFile;
  whole: ChosenFile["whole"];
  stats: ImportStats;
  all: FilmToFind[];
  /** Each film's place in `all`, by title and year. */
  placeOf: Map<string, number>;
  /** The films saved for later, by title and year. */
  wanted: Set<string>;
};

/** Where matching the films to TMDB has got to. */
type Matching =
  | { status: "running" }
  | { status: "done" }
  /** It stopped before the end. `canRetry` is true when trying again might work. */
  | { status: "stopped"; message: string; canRetry: boolean };

/** What happened when the person pressed the main button. */
type Outcome = { summary: KeepSummary; importId: string; onDevice: boolean; undone: boolean };

/**
 * The import screen. A person chooses a file of their films or drops it anywhere on the
 * page: a Letterboxd export (the zip, the unzipped folder, or the loose files), an IMDb
 * ratings file, our own download, or a plain CSV. Which one it is gets worked out in
 * lib/import/sources/detect.ts, and the person is never asked. They see what is in it and
 * watch its films get matched, and then decide to keep them. Films that were not found never
 * hold that up: the ones left undecided are set aside for a later visit. The file is read here
 * in the browser and never uploaded: only titles, years and IMDb ids are sent, to find each film.
 */
export function ImportScreen() {
  const { keep, undo } = useImportedFilms();
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState("");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  // True while files are being dragged over the page.
  const [dragging, setDragging] = useState(false);
  // One entry per film checked so far, in the order of `loaded.all`. Null is a film that was not found.
  const [matches, setMatches] = useState<(MatchedFilm | null)[]>([]);
  const [matching, setMatching] = useState<Matching>({ status: "running" });
  // What the person decided about films that were not found, by the film's place in `loaded.all`.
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
  async function matchFrom(films: FilmToFind[], kind: ChosenFile["kind"], start: number, picked: number) {
    setMatching({ status: "running" });
    for (let at = start; at < films.length; at += IMPORT_MATCH_CHUNK_SIZE) {
      const chunk = films.slice(at, at + IMPORT_MATCH_CHUNK_SIZE);

      let result: MatchChunkResult;
      try {
        // Our own download carries its films' ids, so it can be put back even when nothing can be looked up.
        result = await matchSourceChunk(chunk, kind === "halation" ? "leave-out" : "stop");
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

  /** Reads what the person chose or dropped, and starts matching its films. */
  async function take(files: Promise<PickedFile[]>) {
    const picked = ++pick.current;
    setLoaded(null);
    setMatches([]);
    setFixes({});
    setOutcome(null);
    setProblem("");
    setReading(true);
    try {
      const source = await readPicked(await files);
      if (pick.current !== picked) return;
      const whole = source.whole;
      // The logged films come first and in their own order, so each keeps what its file knows about it.
      const all: FilmToFind[] = filmsToMatch(whole).map((film, index) => whole.films[index] ?? film);
      setLoaded({
        source,
        whole,
        stats: importStats(whole),
        all,
        placeOf: new Map(all.map((film, index) => [filmKey(film), index])),
        wanted: new Set(whole.wanted.map(filmKey)),
      });
      void matchFrom(all, source.kind, 0, picked);
    } catch (error) {
      if (pick.current !== picked) return;
      setProblem(error instanceof ImportError ? error.message : "That could not be read. Choose it again.");
    } finally {
      if (pick.current === picked) setReading(false);
    }
  }

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    // Cleared, so picking the same file again after an error still counts as a change.
    event.target.value = "";
    if (files.length > 0) void take(Promise.resolve(files.map((file) => ({ path: file.name, file }))));
  }

  // How many elements the dragged files are over right now.
  const over = useRef(0);
  // A drop anywhere on the page counts, so the whole window listens while this screen is up.
  const onDrag = useEffectEvent((event: DragEvent) => {
    if (!carriesFiles(event.dataTransfer)) return;
    // Without this the browser would open the dropped file in place of the page.
    event.preventDefault();
    // Moving from one element to the next enters the new one before it leaves the old one,
    // so the count only falls to nothing when the files leave the window.
    if (event.type === "dragenter") over.current++;
    if (event.type === "dragleave") over.current--;
    if (event.type === "drop") over.current = 0;
    setDragging(over.current > 0);
    if (event.type === "drop") {
      if (!reading && event.dataTransfer) void take(droppedFiles(event.dataTransfer));
    }
  });
  useEffect(() => {
    const listener = (event: DragEvent) => onDrag(event);
    const kinds = ["dragenter", "dragover", "dragleave", "drop"] as const;
    for (const kind of kinds) window.addEventListener(kind, listener);
    return () => {
      for (const kind of kinds) window.removeEventListener(kind, listener);
    };
  }, []);

  const whole = loaded?.whole;
  // Only our own download has these: films and lists we already know, which come back as they are.
  const extras = loaded?.source.extras;
  const all = loaded?.all ?? [];
  const loggedCount = whole?.films.length ?? 0;
  // For every film checked so far: the film the person chose, or the one that was found, or null when there is neither.
  const chosen = matches.map((match, index) => {
    const fix = fixes[index];
    if (fix === "skipped") return null;
    return fix ?? match;
  });
  const unmatched = matches.flatMap((match, index) => (match === null ? [index] : []));
  const skipped = new Set(unmatched.filter((index) => fixes[index] === "skipped"));
  const undecided = unmatched.filter((index) => fixes[index] === undefined).length;
  const toKeep = whole ? filmsToKeep(whole, chosen) : [];
  const logged = new Set(toKeep.map((film) => film.tmdbId));
  // A film saved for later is ready when it was found and is not one of the logged films, which stay out of Want to watch.
  const isWanted = (film: NamedFilm) => {
    const match = chosen[loaded?.placeOf.get(filmKey(film)) ?? -1];
    return Boolean(match) && !logged.has(match?.tmdbId ?? 0);
  };
  const ready = whole
    ? {
        films: toKeep.length,
        want: whole.wanted.filter(isWanted).length + (extras?.wantToWatch.length ?? 0),
        lists: whole.lists.length + (extras?.lists.length ?? 0),
      }
    : { films: 0, want: 0, lists: 0 };
  const nothingToKeep = ready.films + ready.want + ready.lists + undecided === 0;

  function keepThem() {
    if (!loaded || !whole) return;
    const importId = crypto.randomUUID();
    const download = loaded.source.kind === "halation" ? { films: whole.films, extras } : undefined;
    const summary = keep({ whole, chosen, skipped }, importId, download);
    setOutcome({ summary, importId, onDevice: isKeptOnDevice(), undone: false });
  }

  /** Why a film that was not found is in the export, when it is not one the person logged. */
  function whereFrom(index: number): string | undefined {
    if (!loaded || index < loggedCount) return undefined;
    return loaded.wanted.has(filmKey(all[index])) ? "Saved for later" : "In a list";
  }

  return (
    <main className="mx-auto w-full max-w-[760px] px-4 pt-7 pb-16">
      <h1 className="text-4xl leading-tight font-bold tracking-tight">Bring your films with you</h1>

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
                Choose the file of your films, or drop it anywhere on this page. It can be an export from Letterboxd, your
                ratings from IMDb, a download from {APP_NAME}, or any spreadsheet saved as CSV with a column of titles. We work
                out which it is.
              </p>
              <p>
                Letterboxd&rsquo;s export page gives you a zip. If your browser unzipped it, drop the folder. On IMDb, open
                Your ratings and choose Export.
              </p>
              <p>
                The file is read on this device. Only film titles, years and IMDb ids are sent, to find each film. Nothing is
                kept until you say so.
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
              <a href={EXPORT_PAGE} target="_blank" rel="noopener noreferrer" className={quietLink}>
                Open Letterboxd&rsquo;s export page<span className="sr-only"> (opens in a new tab)</span>
              </a>
            )}
            {reading && <p className="text-soft">Reading your file</p>}
          </div>

          <p role="alert" className="mt-3 max-w-[60ch] empty:hidden">
            {problem}
          </p>

          {!loaded && !reading && <ImportAside />}

          {loaded && (
            <>
              <div className="mt-6 grid max-w-[60ch] gap-1">
                {loaded.source.about.map((line, index) => (
                  <p key={line} className={index === 0 ? "" : "text-soft"}>
                    {line}
                  </p>
                ))}
              </div>

              <ImportStatsView
                stats={loaded.stats}
                wanted={loaded.whole.wanted.length + (extras?.wantToWatch.length ?? 0)}
                lists={loaded.whole.lists.length + (extras?.lists.length ?? 0)}
              />

              {loaded.whole.warnings.length > 0 && (
                <ul className="mt-4 grid max-w-[60ch] gap-1 text-sm text-soft">
                  {loaded.whole.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              )}

              {/* A download with only lists and saved films in it has nothing to find. */}
              <section aria-labelledby="import-matching" className="mt-10" hidden={all.length === 0}>
                <h2 id="import-matching" className="text-xl leading-tight font-semibold">
                  Finding your films
                </h2>
                {/* When matching could not start at all, the line below says so and a bar at nothing adds nothing. */}
                {(matching.status !== "stopped" || matches.length > 0) && (
                  <MatchProgress checked={matches.length} total={all.length} found={matches.length - unmatched.length} matching={matching} />
                )}
                {matching.status === "stopped" && (
                  <div className="mt-3 max-w-[60ch]">
                    <p role="alert">{matching.message}</p>
                    {matching.canRetry ? (
                      <Button variant="quiet" className="mt-3" onClick={() => void matchFrom(all, loaded.source.kind, matches.length, pick.current)}>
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
                    Find each one now, skip it, or leave it. The ones you leave are set aside, and you can find them on a later
                    visit.
                    {undecided < unmatched.length && ` ${formatCount(undecided)} still to look at.`}
                  </p>
                  <ul className="mt-3 border-t border-line">
                    {unmatched.map((index) => (
                      <UnmatchedFilm
                        key={index}
                        film={{ ...all[index], rating: whole?.films[index]?.rating ?? null }}
                        from={whereFrom(index)}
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
                  <p className="max-w-[60ch] tabular-nums">{keepLine(ready, undecided, skipped.size)}</p>
                  <p className="mt-1 text-sm text-soft">Nothing is kept until you press the button.</p>
                  <Button className="mt-4" disabled={nothingToKeep} onClick={keepThem}>
                    {ready.films === 0 && undecided === 0 && extras ? "Put these back" : "Keep these films"}
                  </Button>
                </section>
              )}
            </>
          )}
        </>
      )}

      {dragging && (
        // Only a picture of where to let go. It takes no clicks, and appears without any movement.
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-50 bg-backdrop p-3">
          <div className="grid h-full place-items-center rounded-dialog border-2 border-dashed border-soft bg-bg/80 p-6 text-center">
            <p className="text-2xl leading-tight font-semibold">Drop your file anywhere</p>
          </div>
        </div>
      )}
    </main>
  );
}

/** "37 films, 9 films for Want to watch and 2 lists are ready to keep. 3 films not found yet will be set aside." */
function keepLine(ready: { films: number; want: number; lists: number }, undecided: number, skipped: number): string {
  const total = ready.films + ready.want + ready.lists;
  const films = (count: number) => (count === 1 ? "1 film" : `${formatCount(count)} films`);
  const lines = [
    total === 0 ? "None of these films were found yet." : `${countsInWords(ready)} ${total === 1 ? "is" : "are"} ready to keep.`,
    ...(undecided > 0 ? [`${films(undecided)} not found yet will be set aside, so you can find ${undecided === 1 ? "it" : "them"} later.`] : []),
    ...(skipped > 0 ? [`${films(skipped)} you skipped will be left out.`] : []),
  ];
  return lines.join(" ");
}

type MatchProgressProps = { checked: number; total: number; found: number; matching: Matching };

/** How far matching has got: a plain bar while it runs, and one line when it is done. */
function MatchProgress({ checked, total, found, matching }: MatchProgressProps) {
  if (matching.status === "done") {
    return (
      <p role="status" className="mt-2 tabular-nums">
        Matched {formatCount(found)} of {total === 1 ? "1 film" : `${formatCount(total)} films`}.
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

/** After the main button: what the import did, a way to take it back, and the films still to find. */
function Kept({ outcome, onUndo }: { outcome: Outcome; onUndo: () => void }) {
  if (outcome.undone) {
    return (
      <div className="mt-4 max-w-[60ch]">
        <p role="status">That import is undone. Everything it added is gone, and nothing you added yourself was touched.</p>
        <p className="mt-5">
          <Link href="/profile" className={quietLink}>
            Back to your profile
          </Link>
        </p>
      </div>
    );
  }

  const { summary } = outcome;
  const { headline, details } = summaryInWords(summary);
  const changed =
    summary.films.added + summary.films.updated + summary.want.added + summary.lists.added + summary.aside.added > 0;

  return (
    <>
      <div className="mt-4 max-w-[60ch]">
        <p role="status" className="text-xl leading-snug font-semibold tabular-nums">
          {headline}
        </p>
        <div className="mt-1 grid gap-1 text-soft tabular-nums">
          {details.map((detail) => (
            <p key={detail}>{detail}</p>
          ))}
          {changed &&
            (outcome.onDevice ? (
              <p>Kept on this device for now.</p>
            ) : (
              <p>This browser would not store them, so they are only here until you close this page.</p>
            ))}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2">
          {changed && (
            <Button variant="quiet" onClick={onUndo}>
              Undo this import
            </Button>
          )}
          <Link href="/profile" className={quietLink}>
            Back to your profile
          </Link>
        </div>
      </div>
      <ImportAside />
    </>
  );
}
