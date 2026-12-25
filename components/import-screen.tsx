"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { Button, buttonClass } from "@/components/button";
import { ListsNotSaved } from "@/components/lists-not-saved";
import { ImportAside } from "@/components/import-aside";
import { ImportDropTarget } from "@/components/import-drop-target";
import { ImportStatsView } from "@/components/import-stats";
import { LogsLeftHere } from "@/components/logs-left-here";
import { UnmatchedFilm, type Fix } from "@/components/import-unmatched";
import { IMPORT_MATCH_CHUNK_SIZE, IMPORT_UNMATCHED_CSV_NAME } from "@/lib/config";
import { saveFile } from "@/lib/export/save-file";
import { formatCount } from "@/lib/format";
import type { MatchChunkResult } from "@/lib/import/actions";
import { filmsToMatch } from "@/lib/import/files";
import { takeHeldFile } from "@/lib/import/held-store";
import type { MatchedFilm } from "@/lib/import/match";
import { logsToKeep, type ReviewChoice } from "@/lib/import/model";
import { readPicked } from "@/lib/import/sources/detect";
import { matchSourceChunk } from "@/lib/import/sources/match";
import type { ChosenFile, SourceFilm } from "@/lib/import/sources/types";
import { importStats, type ImportStats } from "@/lib/import/stats";
import { unmatchedCsv } from "@/lib/import/unmatched-csv";
import { useFileDrop } from "@/lib/import/use-file-drop";
import { afterTry, useImport } from "@/lib/import/use-import";
import { useLists } from "@/lib/lists/use-lists";
import type { ImportCounts, KeepSummary } from "@/lib/import/whole";
import {
  FILES_TAKEN,
  UNDO_NOT_FINISHED,
  UNDO_NOT_STARTED,
  askedToWait,
  UNZIPPED_HINT,
  readyInWords,
  keptInBrowser,
  WANT_NOT_SAVED,
  notSavedYet,
  nothingLeftOut,
  progressInWords,
  refusedInWords,
  savedSoFar,
  summaryInWords,
  undoneInWords,
} from "@/lib/import/words";
import { filmKey, type NamedFilm } from "@/lib/letterboxd/extras";
import { ImportError } from "@/lib/letterboxd/parse";
import type { Refused, SaveProgress } from "@/lib/logs/account";
import { countChanges, NO_CHANGES, type LogChanges } from "@/lib/logs/changes";
import { SIGNED_IN_AS_SOMEONE_ELSE } from "@/lib/logs/wire";
import { useMyProfile } from "@/lib/profile/use-profile";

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
type Outcome = {
  summary: KeepSummary;
  importId: string;
  /** What the reader of the file skipped, said again beside what the import did. */
  warnings: string[];
  /**
   * Whether the log was kept. A browser keeps it at once, so it starts as "yes" there and turns to "no" only when the
   * browser refuses. An account starts as "waiting", because nothing is called saved before the server has answered.
   */
  kept: "waiting" | "yes" | "no";
  /** How many logs the import had to save to the account. 0 until the first answer, and when it could not be counted. */
  total: number;
  /**
   * The logs the account did not take and may take on another try. They are kept here, in memory, and "Try again"
   * sends these and nothing else. A reload forgets them, and importing the file again then adds what is missing.
   */
  left: LogChanges;
  /** How many logs the account refused for good, by reason, over every try. */
  refused: Refused;
  /** Whose account the import was for. "Try again" sends nothing when someone else is signed in by then. */
  person: string | null;
  /** True when someone else turned out to be signed in, so nothing more can be said or done about this import here. */
  someoneElse: boolean;
  /** Set when the server asked for a pause before the rest is sent: how many milliseconds, or null when it did not say. */
  askedToWaitMs?: number | null;
  /** Where the log is kept. */
  keptIn: "account" | "browser";
  /** True when the import's films for Want to watch went to the account, and not to this browser. */
  wantInAccount: boolean;
  /** True when the account did not take every one of those films. */
  wantNotSaved: boolean;
  /** Whether the import was taken back. An account answers a moment after the press, so it is "waiting" first. */
  undone: "no" | "waiting" | "yes" | "failed" | "not-started";
  /** What the import had here just before it was taken back: what the undo removed, and what it left. */
  undoneCounts?: ImportCounts | null;
};

/**
 * The import screen. A person chooses a file of their films or drops it anywhere on the
 * page: a Letterboxd export (the zip, the unzipped folder, or the loose files), an IMDb
 * ratings file, our own download, or a plain CSV. Which one it is gets worked out in
 * lib/import/sources/detect.ts, and the person is never asked. They see what is in it and
 * watch its films get matched, and then decide to keep them, which puts them in their log
 * like any film logged here. Films that were not found never
 * hold that up: the ones left undecided are set aside for a later visit. The file is read here
 * in the browser and never uploaded: only titles, years and IMDb ids are sent, to find each film.
 * Where logs are kept in the account, keeping the films sends each log there, with its rating, watch date, review and tags.
 */
export function ImportScreen() {
  const { keep, undo, countsOf, ready: storesRead, logsOutcome, logsKeptIn, logsProgress, logsPerson, sendAgain, savedKeptIn, savedOutcome } = useImport();
  const { status: profileStatus, needsUsername } = useMyProfile();
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState("");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  // One entry per film checked so far, in the order of `loaded.all`. Null is a film that was not found.
  const [matches, setMatches] = useState<(MatchedFilm | null)[]>([]);
  const [matching, setMatching] = useState<Matching>({ status: "running" });
  // What the person decided about films that were not found, by the film's place in `loaded.all`.
  const [fixes, setFixes] = useState<Record<number, Fix>>({});
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  // True from the press of the main button until the stores are written, so one press keeps the file once.
  const [keeping, setKeeping] = useState(false);
  const keepingNow = useRef(false);
  // What to do with the file's reviews. Private is the careful default: publishing is always the person's own press.
  const [reviews, setReviews] = useState<ReviewChoice>("private");

  // Counts the files picked. Matching checks it after every answer, and stops when another file has been picked since.
  const pick = useRef(0);
  // True once any file has been taken, whether chosen, dropped or held.
  const chose = useRef(false);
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
        result = { ok: false, reason: "failed", message: "Matching stopped when the connection dropped." };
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

  /** Takes a file as it is read, from what the person chose or dropped or from what was held, and starts matching its films. */
  async function take(read: Promise<ChosenFile>) {
    const picked = ++pick.current;
    chose.current = true;
    setLoaded(null);
    setMatches([]);
    setFixes({});
    setReviews("private");
    setOutcome(null);
    setProblem("");
    setReading(true);
    try {
      const source = await read;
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

  // A file read on the public screen before sign-in (/try) is held in this browser. It is loaded
  // here as though it had just been chosen, and taking it also throws the held copy away.
  // A person without a username is about to be sent to the welcome step, so it is left held until they come back.
  const mayTakeHeld = profileStatus !== "loading" && !needsUsername;
  const asked = useRef(false);
  const takeHeld = useEffectEvent(async () => {
    const held = await takeHeldFile();
    // A file the person chose while this was being looked up wins.
    if (held && !chose.current) void take(Promise.resolve(held));
  });
  useEffect(() => {
    // Asked once, even when React runs this effect twice while developing: the second ask would find the copy already gone.
    if (asked.current || !mayTakeHeld) return;
    asked.current = true;
    void takeHeld();
  }, [mayTakeHeld]);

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
  const toKeep = whole ? logsToKeep(whole, chosen, reviews) : { logs: [], films: 0, ratingsLeftOut: 0 };
  const logged = new Set(toKeep.logs.map((log) => log.film.tmdbId));
  // With a review among the logs that would be kept, the person chooses how they are kept. Our own download says for itself.
  const isDownload = loaded?.source.kind === "halation";
  const hasReviews = toKeep.logs.some((log) => log.text.trim() !== "");
  // A film saved for later is ready when it was found and is not one of the logged films, which stay out of Want to watch.
  const isWanted = (film: NamedFilm) => {
    const match = chosen[loaded?.placeOf.get(filmKey(film)) ?? -1];
    return Boolean(match) && !logged.has(match?.tmdbId ?? 0);
  };
  const ready = whole
    ? {
        films: toKeep.films,
        want: whole.wanted.filter(isWanted).length + (extras?.wantToWatch.length ?? 0),
        lists: whole.lists.length + (extras?.lists.length ?? 0),
      }
    : { films: 0, want: 0, lists: 0 };
  const nothingToKeep = ready.films + ready.want + ready.lists + undecided === 0;

  async function keepThem() {
    if (!loaded || !whole || keepingNow.current) return;
    const importId = crypto.randomUUID();
    const download = isDownload ? { extras } : undefined;
    // In an account the import's record is sent before anything is kept, so this answers a moment later (keepImport).
    keepingNow.current = true;
    setKeeping(true);
    const summary = await keep({ whole, chosen, skipped, reviews }, importId, download).finally(() => {
      keepingNow.current = false;
      setKeeping(false);
    });
    const keptIn = logsKeptIn ?? "browser";
    // An import that added no log sent nothing to the account, so there is no answer to wait for.
    const sentLogs = keptIn === "account" && summary.films.logs + summary.films.updated > 0;
    // The same for Want to watch, where the account keeps it.
    const wantInAccount = savedKeptIn === "account";
    const sentWant = wantInAccount && summary.want.added > 0;
    const kept = sentLogs || sentWant ? "waiting" : "yes";
    setOutcome({ summary, importId, warnings: whole.warnings, kept, total: 0, left: NO_CHANGES, refused: {}, person: logsPerson(), someoneElse: false, keptIn, wantInAccount, wantNotSaved: false, undone: "no" });
    const logsSaved = keptIn === "account" && !sentLogs ? null : logsOutcome();
    const wantSaved = sentWant ? savedOutcome() : null;
    if (!logsSaved && !wantSaved) return;
    // Whether it was really kept is only known a moment later.
    void Promise.all([logsSaved, wantSaved]).then(([logs, want]) => {
      setOutcome((now) => {
        if (now?.importId !== importId) return now;
        const tried = logs ? { ...afterTry(now, logs), total: logs.total } : { kept: "yes" as const };
        return { ...now, ...tried, wantNotSaved: want !== null && !want.kept };
      });
    });
  }

  /** Sends again the logs the account did not take, and only those. */
  function tryAgain(importId: string, left: LogChanges, person: string | null) {
    setOutcome((now) => (now?.importId === importId ? { ...now, kept: "waiting" } : now));
    void sendAgain(left, person).then((saved) => {
      setOutcome((now) => {
        if (now?.importId !== importId) return now;
        return saved === "someone-else" ? { ...now, kept: "no", someoneElse: true } : { ...now, ...afterTry(now, saved) };
      });
    });
  }

  /** Takes the import back. In an account it is called undone only once the server has answered. */
  function undoIt(importId: string, keptIn: Outcome["keptIn"], person: string | null) {
    const undoneCounts = countsOf(importId);
    setOutcome((now) => (now?.importId === importId ? { ...now, undone: keptIn === "account" ? "waiting" : "yes", undoneCounts } : now));
    void undo(importId, keptIn === "account" ? person : undefined).then(({ came, had }) => {
      setOutcome((now) => {
        if (now?.importId !== importId) return now;
        if (came === "someone-else") return { ...now, undone: "no", someoneElse: true };
        // What the undo itself read just before it began is what it removed and left.
        return { ...now, undone: came === "undone" ? "yes" : came === "not-started" ? "not-started" : "failed", undoneCounts: had ?? now.undoneCounts };
      });
    });
  }

  /** Saves the films that were not found as a small CSV, so the person has them whatever they decide here. */
  function saveUnmatched() {
    const films = unmatched.map((index) => ({ ...all[index], rating: whole?.films[index]?.rating ?? null }));
    saveFile(IMPORT_UNMATCHED_CSV_NAME, new Blob([unmatchedCsv(films)], { type: "text/csv" }));
  }

  /** Why a film that was not found is in the export, when it is not one the person logged. */
  function whereFrom(index: number): string | undefined {
    if (!loaded || index < loggedCount) return undefined;
    return loaded.wanted.has(filmKey(all[index])) ? "For Want to watch" : "In a list";
  }

  return (
    <main className="mx-auto w-full max-w-[760px] px-4 pt-7 pb-16">
      <h1 className="text-4xl leading-tight font-bold tracking-tight">Import your films</h1>

      {outcome ? (
        <Kept
          outcome={outcome}
          progress={logsProgress}
          onUndo={() => undoIt(outcome.importId, outcome.keptIn, outcome.person)}
          onTryAgain={() => tryAgain(outcome.importId, outcome.left, outcome.person)}
        />
      ) : (
        <>
          {!loaded && (
            <div className="mt-2.5 grid max-w-[60ch] gap-2 text-soft">
              <p>{FILES_TAKEN}</p>
              <p>{UNZIPPED_HINT}</p>
              {/* Which line is true is known once the store has asked where the log is kept. Neither is said before. */}
              {logsKeptIn && <p>{WHAT_IS_SENT[logsKeptIn]}</p>}
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2">
            <label
              className={
                loaded
                  ? `${quietLink} tap-room has-focus-visible:outline-2 has-focus-visible:outline-offset-3 has-focus-visible:outline-accent`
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
              <a href={EXPORT_PAGE} target="_blank" rel="noopener noreferrer" className={`${quietLink} inline-flex min-h-11 items-center`}>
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
                whole={loaded.whole}
                stats={loaded.stats}
                asTheyWere={isDownload}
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
                    {matching.canRetry && (
                      <Button variant="quiet" className="mt-3" onClick={() => void matchFrom(all, loaded.source.kind, matches.length, pick.current)}>
                        Try again
                      </Button>
                    )}
                  </div>
                )}
              </section>

              {unmatched.length > 0 && (
                <section aria-labelledby="import-unmatched" className="mt-10">
                  <h2 id="import-unmatched" className="text-xl leading-tight font-semibold tabular-nums">
                    {unmatched.length === 1 ? "1 film not found" : `${formatCount(unmatched.length)} films not found`}
                  </h2>
                  <button type="button" className={`${quietLink} mt-1 min-h-11 text-sm sm:min-h-9`} onClick={saveUnmatched}>
                    Save {unmatched.length === 1 ? "this one" : "these"} as a CSV file
                  </button>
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
                  {!isDownload && hasReviews && <ReviewChoices choice={reviews} onChoose={setReviews} />}
                  <p className="max-w-[60ch] tabular-nums">{keepLine(ready, undecided, skipped.size)}</p>
                  <Button className="mt-4" disabled={nothingToKeep || !storesRead || keeping} onClick={() => void keepThem()}>
                    {ready.films === 0 && undecided === 0 && extras ? "Put these back" : "Keep these films"}
                  </Button>
                </section>
              )}
            </>
          )}
        </>
      )}

      {dragging && <ImportDropTarget />}
      {/* Last on the screen, so nothing moves when it arrives. */}
      <LogsLeftHere className="mt-10" />
    </main>
  );
}

/** "37 films for your log, 9 for Want to watch and 2 lists are ready to keep. 3 films not found will be set aside to find later." */
function keepLine(ready: { films: number; want: number; lists: number }, undecided: number, skipped: number): string {
  const total = ready.films + ready.want + ready.lists;
  const films = (count: number) => (count === 1 ? "1 film" : `${formatCount(count)} films`);
  const lines = [
    total === 0 ? "None of these films were found." : `${readyInWords(ready)} ${total === 1 ? "is" : "are"} ready to keep.`,
    ...(undecided > 0 ? [`${films(undecided)} not found will be set aside to find later.`] : []),
    ...(skipped > 0 ? [`${films(skipped)} you skipped will be left out.`] : []),
  ];
  return lines.join(" ");
}

type ReviewChoicesProps = { choice: ReviewChoice; onChoose: (choice: ReviewChoice) => void };

/** The one choice about the reviews in a file, made before anything is kept: publish them, or keep them private. */
function ReviewChoices({ choice, onChoose }: ReviewChoicesProps) {
  const options: { id: ReviewChoice; label: string; explanation: string }[] = [
    {
      id: "private",
      label: "Keep my reviews private",
      explanation: "Publish them later, one at a time or all at once.",
    },
    {
      id: "publish",
      label: "Publish my reviews",
      explanation: "Each keeps its watch date. Nobody is told, and nothing shows up as new.",
    },
  ];

  return (
    <fieldset className="mb-6 max-w-[60ch]">
      <legend className="text-xl leading-tight font-semibold">Your reviews</legend>
      <div className="mt-2 grid gap-1">
        {options.map((option) => (
          <label key={option.id} className="flex min-h-11 cursor-pointer items-start gap-3 py-1.5">
            <input
              type="radio"
              name="import-reviews"
              value={option.id}
              checked={choice === option.id}
              onChange={() => onChoose(option.id)}
              className="mt-1 size-4 shrink-0 accent-ink"
            />
            <span>
              <span className="block font-semibold">{option.label}</span>
              <span className="block text-sm text-soft">{option.explanation}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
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
    <ProgressBar done={checked} total={total} label="Films matched">
      {matching.status === "running" ? "Matching" : "Matched"} {formatCount(checked)} of {formatCount(total)}
    </ProgressBar>
  );
}

type ProgressBarProps = { done: number; total: number; label: string; children: ReactNode };

/** One line and a plain bar under it. The numbers are all the same width, so the line never shifts as they change. */
function ProgressBar({ done, total, label, children }: ProgressBarProps) {
  return (
    <div className="mt-2 max-w-[560px]">
      <p className="text-soft tabular-nums">{children}</p>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        className="mt-2 h-1.5 overflow-hidden rounded-xs bg-raised"
      >
        <div className="h-full bg-soft transition-[width] duration-150 ease-out" style={{ width: `${(done / Math.max(total, 1)) * 100}%` }} />
      </div>
    </div>
  );
}

/**
 * How far the logs on their way to the account have got. The store says it after every request (lib/logs/store.ts).
 * Before the first request there is nothing to say yet, and the same room is kept so nothing moves when there is.
 */
function AccountProgress({ progress, label }: { progress: SaveProgress | null; label: string }) {
  const { done, total } = progress ?? { done: 0, total: 0 };
  return (
    <ProgressBar done={done} total={total} label={label}>
      {progress ? progressInWords(done, total) : "\u00a0"}
    </ProgressBar>
  );
}

/**
 * The one line that says where the log is kept. It is true of the code: see createMyLogs in lib/logs/store.ts.
 * The films set aside are kept in the browser either way, which keptInBrowser says for an account.
 * Want to watch is kept where the log is (createMySaved in lib/saved/store.ts), and WHERE_KEPT_WITH_WANT says so.
 * The lists are kept where the lists store says, and keptInBrowser names them only when that is the browser.
 */
const WHERE_KEPT = {
  browser: {
    yes: "Your log is kept in this browser and nowhere else.",
    no: "This browser wouldn’t store them. They’re gone when you close this page.",
  },
  account: { yes: "Your log is kept in your account." },
};

/** In place of the account's line when the import also put films in Want to watch there. */
const WHERE_KEPT_WITH_WANT = "Your log and Want to watch are kept in your account.";

/**
 * What leaves the browser, said before a file is chosen. Each is true of one way the log is kept: matching sends
 * titles, years and IMDb ids either way, and an account is also sent every log that is kept
 * (accountKeeper in lib/logs/account.ts), every film for Want to watch (savedAccount in lib/saved/account.ts) and
 * every list (listsKeeper in lib/lists/account.ts).
 */
const WHAT_IS_SENT = {
  browser: "The file is read in this browser. Only film titles, years and IMDb ids are sent, to find each film. Nothing is kept until you say so.",
  account:
    "The file is read in this browser. To find each film, only titles, years and IMDb ids are sent. Nothing is kept until you say so. Then each film’s rating, watch date, review and tags are saved to your account. Private logs and reviews are saved there too, and so are the films for Want to watch and the lists you keep.",
};

/** The store could not count what was not saved: the write was never sent, or the account could not be read after it. */
const NOT_SAVED = "This wasn’t saved to your account. Reload the page and import the file again.";

type KeptProps = { outcome: Outcome; progress: SaveProgress | null; onUndo: () => void; onTryAgain: () => void };

/** After the main button: what the import did, a way to take it back, and the films still to find. */
function Kept({ outcome, progress, onUndo, onTryAgain }: KeptProps) {
  const { keptIn: listsKeptIn } = useLists();
  if (outcome.undone === "waiting" || outcome.undone === "yes") {
    // Something the person changed since the import stays, and then the screen says what went and what stayed.
    const counts = outcome.undoneCounts;
    const leftSome = counts && (counts.elsewhere || counts.stays.logs + counts.stays.filled + counts.stays.lists > 0) ? undoneInWords(counts) : null;
    return (
      <div className="mt-4 max-w-[60ch]">
        <p role="status">
          {outcome.undone === "waiting"
            ? "Undoing that import."
            : leftSome
              ? `That import is undone. ${leftSome.join(" ")}`
              : "That import is undone. What it added is gone, and nothing else was touched."}
        </p>
        {outcome.undone === "waiting" && outcome.keptIn === "account" && <AccountProgress progress={progress} label="Logs removed from your account" />}
        <p className="mt-5">
          <Link href="/profile" className={quietLink}>
            Back to your profile
          </Link>
        </p>
      </div>
    );
  }

  // Part of the import is gone and part is not, so what the import did is no longer true to say. Only what is
  // known is said: the undo did not finish, and it can be run again.
  if ((outcome.undone === "failed" || outcome.undone === "not-started") && outcome.keptIn === "account") {
    return (
      <div className="mt-4 max-w-[60ch]">
        <p role="alert">{outcome.undone === "failed" ? UNDO_NOT_FINISHED : UNDO_NOT_STARTED}</p>
        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2">
          <Button variant="quiet" onClick={onUndo}>
            Undo this import
          </Button>
          <Link href="/profile" className={quietLink}>
            Back to your profile
          </Link>
        </div>
      </div>
    );
  }

  // Another person is signed in now. Nothing here is theirs, and nothing more is known about the import.
  if (outcome.someoneElse) {
    return (
      <p role="alert" className="mt-4 max-w-[60ch]">
        {SIGNED_IN_AS_SOMEONE_ELSE}
      </p>
    );
  }

  // Nothing is called saved before the server has answered, so until then this says only how far it has got.
  if (outcome.kept === "waiting") {
    return (
      <div className="mt-4 max-w-[60ch]">
        <p role="status" className="text-xl leading-snug font-semibold">
          Saving to your account.
        </p>
        <AccountProgress progress={progress} label="Logs saved to your account" />
      </div>
    );
  }

  const { summary } = outcome;
  const changed =
    summary.films.logs + summary.films.updated + summary.want.added + summary.lists.added + summary.aside.added > 0;
  const inBrowser = outcome.keptIn === "account" ? keptInBrowser(summary, outcome.wantInAccount, listsKeptIn === "account") : "";
  const wantNotSaved = outcome.wantNotSaved && <p role="alert">{WANT_NOT_SAVED}</p>;
  // A browser that would not store the undo. An account's failed undo is said on its own, above.
  const undoFailed = outcome.undone === "failed" && <p role="alert">{UNDO_NOT_FINISHED}</p>;
  const undoButton = changed && (
    <Button variant="quiet" onClick={onUndo}>
      Undo this import
    </Button>
  );

  // The account did not take every log. What it did take is said first, then what is left and what can be done.
  if (outcome.keptIn === "account" && outcome.kept === "no") {
    const left = countChanges(outcome.left);
    const refused = refusedInWords(outcome.refused);
    const notSaved = left + Object.values(outcome.refused).reduce((sum, count) => sum + count, 0);
    const counted = notSaved > 0 && outcome.total >= notSaved;
    return (
      <>
        <div className="mt-4 max-w-[60ch]">
          <p role="alert" className="text-xl leading-snug font-semibold tabular-nums">
            {counted ? savedSoFar(outcome.total - notSaved, outcome.total) : NOT_SAVED}
          </p>
          <div className="mt-1 grid gap-1 text-soft tabular-nums">
            {counted && left > 0 && <p>{notSavedYet(left)}</p>}
            {counted && left > 0 && outcome.askedToWaitMs !== undefined && <p>{askedToWait(outcome.askedToWaitMs)}</p>}
            {counted && refused.map((line) => <p key={line}>{line}</p>)}
            {wantNotSaved}
            {inBrowser && <p>{inBrowser}</p>}
            <ListsNotSaved />
            {undoFailed}
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2">
            {counted && left > 0 && <Button onClick={onTryAgain}>Try again</Button>}
            {undoButton}
            <Link href={counted && outcome.total > notSaved ? "/profile/log" : "/profile"} className={quietLink}>
              {counted && outcome.total > notSaved ? "See your log" : "Back to your profile"}
            </Link>
          </div>
        </div>
        <ImportAside />
      </>
    );
  }

  const { headline, details } = summaryInWords(summary);
  // "Nothing was left out" is only true once the log is kept.
  const complete = outcome.kept === "yes" ? nothingLeftOut(summary, outcome.warnings.length) : "";
  const wantKept = outcome.wantInAccount && summary.want.added > 0 && !outcome.wantNotSaved;
  const inAccount = wantKept ? WHERE_KEPT_WITH_WANT : WHERE_KEPT.account.yes;
  const whereKept = outcome.keptIn === "account" ? inAccount : WHERE_KEPT.browser[outcome.kept === "no" ? "no" : "yes"];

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
          {/* What the reader of the file skipped was said before the button. It is said again here, with what was left out. */}
          {changed && outcome.warnings.map((warning) => <p key={warning}>{warning}</p>)}
          {complete && <p>{complete}</p>}
          {wantNotSaved}
          {changed && <p>{whereKept}</p>}
          {changed && inBrowser && <p>{inBrowser}</p>}
          <ListsNotSaved />
          {undoFailed}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2">
          {undoButton}
          <Link href={summary.films.logs > 0 ? "/profile/log" : "/profile"} className={quietLink}>
            {summary.films.logs > 0 ? "See your log" : "Back to your profile"}
          </Link>
        </div>
      </div>
      <ImportAside />
    </>
  );
}
