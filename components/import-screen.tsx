"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useRef, useState, type ChangeEvent } from "react";
import { Button, buttonClass } from "@/components/button";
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
import { useImport } from "@/lib/import/use-import";
import type { KeepSummary } from "@/lib/import/whole";
import { FILES_TAKEN, UNZIPPED_HINT, countsInWords, nothingLeftOut, summaryInWords } from "@/lib/import/words";
import { filmKey, type NamedFilm } from "@/lib/letterboxd/extras";
import { ImportError } from "@/lib/letterboxd/parse";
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
  /** How many logs the account did not take, when it could count them. */
  notSaved: number;
  /** True when importing the file again might add what was not saved. */
  tryAgain: boolean;
  /** Where the log is kept. */
  keptIn: "account" | "browser";
  /** Whether the import was taken back. An account answers a moment after the press, so it is "waiting" first. */
  undone: "no" | "waiting" | "yes" | "failed";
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
  const { keep, undo, ready: storesRead, logsOutcome, logsKeptIn } = useImport();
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

  function keepThem() {
    if (!loaded || !whole) return;
    const importId = crypto.randomUUID();
    const download = isDownload ? { extras } : undefined;
    const summary = keep({ whole, chosen, skipped, reviews }, importId, download);
    const keptIn = logsKeptIn ?? "browser";
    const kept = keptIn === "account" ? "waiting" : "yes";
    setOutcome({ summary, importId, warnings: whole.warnings, kept, notSaved: 0, tryAgain: false, keptIn, undone: "no" });
    // Whether the log was really kept is only known a moment later.
    void logsOutcome().then(({ kept, notSaved, tryAgain }) => {
      setOutcome((now) => (now?.importId === importId ? { ...now, kept: kept ? "yes" : "no", notSaved, tryAgain } : now));
    });
  }

  /** Takes the import back. In an account it is called undone only once the server has answered. */
  function undoIt(importId: string, keptIn: Outcome["keptIn"]) {
    undo(importId);
    setOutcome((now) => (now?.importId === importId ? { ...now, undone: keptIn === "account" ? "waiting" : "yes" } : now));
    void logsOutcome().then(({ kept }) => {
      setOutcome((now) => (now?.importId === importId ? { ...now, undone: kept ? "yes" : "failed" } : now));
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
        <Kept outcome={outcome} onUndo={() => undoIt(outcome.importId, outcome.keptIn)} />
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
                  <Button className="mt-4" disabled={nothingToKeep || !storesRead} onClick={keepThem}>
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

/** "37 films, 9 films for Want to watch and 2 lists are ready to keep. 3 films not found will be set aside to find later." */
function keepLine(ready: { films: number; want: number; lists: number }, undecided: number, skipped: number): string {
  const total = ready.films + ready.want + ready.lists;
  const films = (count: number) => (count === 1 ? "1 film" : `${formatCount(count)} films`);
  const lines = [
    total === 0 ? "None of these films were found." : `${countsInWords(ready)} ${total === 1 ? "is" : "are"} ready to keep.`,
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

/**
 * The one line that says where the log is kept, and whether this import got there. It is true of the code: see
 * createMyLogs in lib/logs/store.ts. Want to watch, lists and the films set aside are kept in the browser either way.
 */
const WHERE_KEPT = {
  browser: {
    waiting: "",
    yes: "Your log is kept in this browser and nowhere else.",
    no: "This browser wouldn’t store them. They’re gone when you close this page.",
  },
  account: {
    waiting: "Saving to your account.",
    yes: "Your log is kept in your account.",
    no: "",
  },
};

/**
 * What leaves the browser, said before a file is chosen. Each is true of one way the log is kept: matching sends
 * titles, years and IMDb ids either way, and an account is also sent every log that is kept
 * (accountKeeper in lib/logs/account.ts). Want to watch and lists are not sent anywhere.
 */
const WHAT_IS_SENT = {
  browser: "The file is read in this browser. Only film titles, years and IMDb ids are sent, to find each film. Nothing is kept until you say so.",
  account:
    "The file is read in this browser. To find each film, only titles, years and IMDb ids are sent. Nothing is kept until you say so. Then each film’s rating, watch date, review and tags are saved to your account. Private logs and reviews are saved there too.",
};

/**
 * What to say when an account did not take all of an import. Importing again is only suggested when it can help:
 * a log the account refuses for what is in it would be refused again.
 */
function notSavedLine({ notSaved, tryAgain }: Pick<Outcome, "notSaved" | "tryAgain">): string {
  if (notSaved === 0) return "This wasn’t saved to your account. Reload the page and import the file again.";
  const one = notSaved === 1;
  const count = one ? "1 log wasn’t" : `${formatCount(notSaved)} logs weren’t`;
  return tryAgain
    ? `${count} saved to your account. Import the file again to add ${one ? "it" : "them"}.`
    : `${count} saved to your account. Importing the file again won’t add ${one ? "it" : "them"}.`;
}

/** The account did not take the whole undo. What is left of the import is on screen again, and Undo is still there. */
const UNDO_NOT_FINISHED = "The undo didn’t finish. Some of what that import added is still in your account. Try again.";

/** After the main button: what the import did, a way to take it back, and the films still to find. */
function Kept({ outcome, onUndo }: { outcome: Outcome; onUndo: () => void }) {
  if (outcome.undone === "waiting" || outcome.undone === "yes") {
    return (
      <div className="mt-4 max-w-[60ch]">
        <p role="status">
          {outcome.undone === "waiting" ? "Undoing that import." : "That import is undone. What it added is gone, and nothing else was touched."}
        </p>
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
  // "Nothing was left out" is only true once the log is kept, which an account says a moment later.
  const complete = outcome.kept === "yes" ? nothingLeftOut(summary, outcome.warnings.length) : "";
  const whereKept = outcome.keptIn === "account" && outcome.kept === "no" ? notSavedLine(outcome) : WHERE_KEPT[outcome.keptIn][outcome.kept];
  const changed =
    summary.films.logs + summary.films.updated + summary.want.added + summary.lists.added + summary.aside.added > 0;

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
          {changed && <p>{whereKept}</p>}
          {outcome.undone === "failed" && <p role="alert">{UNDO_NOT_FINISHED}</p>}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2">
          {changed && (
            <Button variant="quiet" onClick={onUndo}>
              Undo this import
            </Button>
          )}
          <Link href="/profile" className={quietLink}>
            {summary.films.logs > 0 ? "See your log" : "Back to your profile"}
          </Link>
        </div>
      </div>
      <ImportAside />
    </>
  );
}
