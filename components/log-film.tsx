"use client";

import Link from "next/link";
import type { Route } from "next";
import { useEffect, useRef, useState, useTransition, type CSSProperties, type ReactNode } from "react";
import { Button, buttonClass, type ButtonVariant } from "@/components/button";
import { CheckRow } from "@/components/check-row";
import { ChoiceChips } from "@/components/choice-chips";
import { CountUp } from "@/components/count-up";
import { Dialog } from "@/components/dialog";
import { Textarea, TextInput } from "@/components/field";
import { Poster } from "@/components/poster";
import { StarRatingInput } from "@/components/star-rating";
import {
  FILM_CUTS,
  HOW_WATCHED,
  LOG_VERSION_NOTE_MAX_CHARS,
  LOG_WATCHED_WITH_MAX_CHARS,
  LOG_WHERE_MAX_CHARS,
  REVIEW_MAX_CHARS,
  SEARCH_MAX_CHARS,
} from "@/lib/config";
import { formatScore } from "@/lib/format";
import { keepRecordSoon } from "@/lib/calls/keep";
import { findEntry, isSettled, resultLine, type Entry, type Settled } from "@/lib/calls/model";
import { recordStore } from "@/lib/calls/store";
import { findFilmsToLog, saveLog, type SaveLogResult } from "@/lib/logs/actions";
import { clearDraft, readDraft, writeDraft, type LogDraft } from "@/lib/logs/draft";
import { chosenDetailsLine, marksSpoilers, reviewHint, savedLine, type LogChoices, type PickedFilm } from "@/lib/logs/log";
import { starFillPercent } from "@/lib/ratings";
import { addLog, isLogFull, type MyLog } from "@/lib/logs/mine";
import { logStore } from "@/lib/logs/store";
import { localDay } from "@/lib/saved/model";
import { forgetSavedFilm } from "@/lib/saved/store";

// How long to wait after the last keystroke before searching, in milliseconds.
const TYPING_PAUSE = 250;

type LogFilmButtonProps = {
  /** The film to log. Without one, the window starts by asking which film. */
  film?: PickedFilm;
  variant?: ButtonVariant;
  children: ReactNode;
};

/** A button that opens the log window. */
export function LogFilmButton({ film, variant, children }: LogFilmButtonProps) {
  const [open, setOpen] = useState(false);
  // Counts how many times the window has been opened. Each opening starts fresh.
  const [opening, setOpening] = useState(0);

  return (
    <>
      <Button
        variant={variant}
        onClick={() => {
          setOpening(opening + 1);
          setOpen(true);
        }}
      >
        {children}
      </Button>
      {opening > 0 && <LogWindow key={opening} open={open} film={film} onClose={() => setOpen(false)} />}
    </>
  );
}

/**
 * Puts the keyboard at the start of a step: its first field, or its link.
 * The browser's dialog reads the autofocus mark when the window opens, and
 * focus() covers a step that appears while the window is already open.
 */
function focusStep(step: HTMLElement | null) {
  // A rating that is already chosen comes first, so the arrow keys carry on from it.
  const target =
    step?.querySelector<HTMLElement>("input:checked") ?? step?.querySelector<HTMLElement>("input, a[href]");
  target?.setAttribute("autofocus", "");
  target?.focus();
}

// Poster beside the fields. On a narrow phone the poster shrinks and sits above them.
const stepGrid =
  "grid gap-x-5 gap-y-4 min-[480px]:grid-cols-[clamp(88px,26%,150px)_minmax(0,1fr)] max-[479px]:[&>:first-child]:w-[88px]";

type Saved = Extract<SaveLogResult, { ok: true }>;

/** What the last step says where logs cannot be scored yet (see `scored` in lib/logs/actions.ts). */
const NOT_SCORED_YET = "Your log is kept on this device for now, so it does not count toward any score yet.";

/**
 * The log window, in three steps: pick a film, rate it (a review is optional),
 * then see how the rating sits next to the Everyone score.
 */
function LogWindow({ open, film: givenFilm, onClose }: { open: boolean; film?: PickedFilm; onClose: () => void }) {
  // An unfinished log from before a reload comes back, unless this window was opened for another film.
  const [start] = useState(() => {
    const draft = readDraft();
    if (!givenFilm || draft?.film.id === givenFilm.id) return draft;
    return {
      film: givenFilm,
      rating: null,
      text: "",
      howWatched: null,
      cut: null,
      versionNote: "",
      where: "",
      watchedWith: "",
      didNotFinish: false,
      onlyMe: false,
      spoilers: false,
    };
  });

  const [film, setFilm] = useState<PickedFilm | null>(start?.film ?? null);
  const [rating, setRating] = useState<number | null>(start?.rating ?? null);
  const [text, setText] = useState(start?.text ?? "");
  const [howWatched, setHowWatched] = useState(start?.howWatched ?? null);
  const [cut, setCut] = useState(start?.cut ?? null);
  // Three short details in the person's own words. Each starts empty: nothing is carried over from an earlier log.
  const [versionNote, setVersionNote] = useState(start?.versionNote ?? "");
  const [where, setWhere] = useState(start?.where ?? "");
  const [watchedWith, setWatchedWith] = useState(start?.watchedWith ?? "");
  const [didNotFinish, setDidNotFinish] = useState(start?.didNotFinish ?? false);
  const [onlyMe, setOnlyMe] = useState(start?.onlyMe ?? false);
  const [spoilers, setSpoilers] = useState(start?.spoilers ?? false);
  // The mark is about the words, so it only holds while something is written.
  const givesAwayPlot = marksSpoilers({ text, spoilers });
  const choices: LogChoices = { didNotFinish, onlyMe };
  // The optional details stay folded away until asked for, unless the draft already has one.
  const [detailsOpen, setDetailsOpen] = useState(
    Boolean(
      start?.howWatched ||
        start?.cut ||
        start?.versionNote ||
        start?.where ||
        start?.watchedWith ||
        start?.didNotFinish ||
        start?.onlyMe ||
        start?.spoilers,
    ),
  );
  const [saved, setSaved] = useState<Saved | null>(null);
  // What the site had guessed for this film, and the person's own call if they made one, now answered by this log.
  const [answered, setAnswered] = useState<(Entry & Settled) | null>(null);
  const [problem, setProblem] = useState("");
  const [saving, startSaving] = useTransition();

  /** Keeps the unfinished log in the browser, with whatever just changed. */
  function keepDraft(changes: Partial<LogDraft>) {
    const draft = { film, rating, text, howWatched, cut, versionNote, where, watchedWith, didNotFinish, onlyMe, spoilers, ...changes };
    if (draft.film) writeDraft({ ...draft, film: draft.film });
  }

  function pick(picked: PickedFilm) {
    setFilm(picked);
    keepDraft({ film: picked });
  }

  function pickAgain() {
    setFilm(null);
    setProblem("");
    clearDraft();
  }

  function save() {
    // A rating is needed, except for a film they did not finish.
    if (!film || (rating === null && !didNotFinish)) return;
    setProblem("");
    startSaving(async () => {
      // A rating or a detail that was not chosen is left out.
      const result = await saveLog({
        filmId: film.id,
        rating: rating ?? undefined,
        text,
        howWatched: howWatched ?? undefined,
        cut: cut ?? undefined,
        versionNote,
        where,
        watchedWith,
        didNotFinish,
        onlyMe,
        spoilers: givesAwayPlot,
      });
      if (!result.ok) return setProblem(result.message);

      // The log goes into the person's own log, as the server checked it (lib/logs/store.ts).
      await logStore.ready();
      const logs = logStore.read();
      if (isLogFull(logs)) return setProblem("Your log is full for now, so this could not be saved.");
      const now = new Date();
      const log: MyLog = {
        ...result.log,
        id: crypto.randomUUID(),
        film: {
          filmId: film.id,
          title: film.title,
          year: film.year,
          accent: film.accent,
          ...(film.tmdbId !== undefined && { tmdbId: film.tmdbId }),
          ...(film.director && { director: film.director }),
          ...(film.poster && { poster: film.poster }),
        },
        // The day on the person's own calendar, not the server's.
        watchedOn: localDay(now),
        loggedAt: now.toISOString(),
      };
      const after = addLog(logs, log);
      logStore.write(after);
      clearDraft();
      forgetSavedFilm(film.id);
      // A rating answers the site's guess for this film, and the person's call if they made one.
      // The last step says how it came out. An entry settled before this log is old news.
      await keepRecordSoon(logs, after, log.loggedAt);
      const entry = findEntry(recordStore.read(), log.film);
      if (entry && isSettled(entry) && entry.settled.at === log.loggedAt) setAnswered(entry);
      setSaved(result);
    });
  }

  // The chosen details as one line, shown beside the fold when it is closed.
  const chosenDetails = chosenDetailsLine({
    howWatched,
    cut,
    versionNote,
    where,
    watchedWith,
    didNotFinish,
    onlyMe,
    spoilers: givesAwayPlot,
  });
  const title = saved ? "Saved to your log" : film ? film.title : "What did you watch?";

  return (
    <Dialog open={open} onClose={onClose} title={title}>
      {/* Inside the window, stars and the main button take the film's color. */}
      <div style={film ? ({ "--accent": film.accent } as CSSProperties) : undefined}>
        {!film && <PickStep onPick={pick} />}

        {film && !saved && (
          <form
            ref={focusStep}
            className={`mt-2 ${stepGrid}`}
            onSubmit={(event) => {
              event.preventDefault();
              save();
            }}
          >
            <div>
              <Poster title={film.title} year={film.year} src={film.poster} color={film.accent} decorative />
              {!givenFilm && (
                <button
                  type="button"
                  onClick={pickAgain}
                  className="mt-1 min-h-11 cursor-pointer text-left text-sm text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink"
                >
                  Pick another film
                </button>
              )}
            </div>
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <b>
                  Your rating
                  {/* The stars stay, but a film they did not finish can be saved without them. */}
                  {didNotFinish && <span className="font-normal text-soft"> (optional)</span>}
                </b>
                {didNotFinish && rating !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      setRating(null);
                      keepDraft({ rating: null });
                    }}
                    className="cursor-pointer text-sm text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink max-sm:min-h-11"
                  >
                    Clear rating
                  </button>
                )}
              </div>
              <StarRatingInput
                name="rating"
                value={rating}
                label={didNotFinish ? "Your rating (optional)" : "Your rating"}
                onChange={(next) => {
                  setRating(next);
                  keepDraft({ rating: next });
                }}
              />
              <label className="mt-2 block">
                <b className="mb-1.5 block">Your review</b>
                <Textarea
                  name="text"
                  value={text}
                  maxLength={REVIEW_MAX_CHARS}
                  placeholder="What was the film going for? Did it get there? Name a scene that shows it."
                  aria-describedby="log-review-hint"
                  onChange={(event) => {
                    setText(event.target.value);
                    keepDraft({ text: event.target.value });
                  }}
                />
              </label>
              <p id="log-review-hint" className="mt-1.5 text-sm text-soft tabular-nums">
                {reviewHint(text, choices)}
              </p>

              {/* One quiet line until opened, so a quick rating stays quick. */}
              <div className="mt-1 flex flex-wrap items-center gap-x-3">
                <button
                  type="button"
                  aria-expanded={detailsOpen}
                  aria-controls="log-details"
                  onClick={() => setDetailsOpen(!detailsOpen)}
                  className="min-h-11 cursor-pointer text-left text-sm text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink"
                >
                  {detailsOpen ? "Hide details" : chosenDetails ? "Change details" : "Add details"}
                </button>
                {!detailsOpen && chosenDetails && <span className="min-w-0 text-sm wrap-anywhere text-accent">{chosenDetails}</span>}
              </div>
              <div id="log-details" hidden={!detailsOpen} className="mb-2 grid gap-3">
                <ChoiceChips
                  label="How you watched it"
                  options={HOW_WATCHED}
                  value={howWatched}
                  onChange={(next) => {
                    setHowWatched(next);
                    keepDraft({ howWatched: next });
                  }}
                />
                <ChoiceChips
                  label="Which cut"
                  options={FILM_CUTS}
                  value={cut}
                  onChange={(next) => {
                    setCut(next);
                    keepDraft({ cut: next });
                  }}
                />
                <DetailField
                  label="Version note"
                  name="versionNote"
                  value={versionNote}
                  maxLength={LOG_VERSION_NOTE_MAX_CHARS}
                  placeholder="4K restoration, live score"
                  onChange={(next) => {
                    setVersionNote(next);
                    keepDraft({ versionNote: next });
                  }}
                />
                <div className="grid gap-3 sm:grid-cols-2">
                  <DetailField
                    label="Where"
                    name="where"
                    value={where}
                    maxLength={LOG_WHERE_MAX_CHARS}
                    placeholder="A cinema’s name"
                    onChange={(next) => {
                      setWhere(next);
                      keepDraft({ where: next });
                    }}
                  />
                  <DetailField
                    label="With"
                    note="only you see this"
                    name="watchedWith"
                    value={watchedWith}
                    maxLength={LOG_WATCHED_WITH_MAX_CHARS}
                    placeholder="Who you saw it with"
                    onChange={(next) => {
                      setWatchedWith(next);
                      keepDraft({ watchedWith: next });
                    }}
                  />
                </div>
                <div>
                  <CheckRow
                    label="Did not finish"
                    explanation="No rating needed. It will not count toward any score."
                    checked={didNotFinish}
                    onChange={(next) => {
                      setDidNotFinish(next);
                      keepDraft({ didNotFinish: next });
                    }}
                  />
                  <CheckRow
                    label="Only you can see this"
                    explanation="The film, date, rating and note stay private."
                    checked={onlyMe}
                    onChange={(next) => {
                      setOnlyMe(next);
                      keepDraft({ onlyMe: next });
                    }}
                  />
                  {/* Only once something is written: with no words there is nothing to cover. */}
                  {text.trim() !== "" && (
                    <CheckRow
                      label="This review gives away the plot"
                      explanation="It stays covered until a reader chooses to see it."
                      checked={spoilers}
                      onChange={(next) => {
                        setSpoilers(next);
                        keepDraft({ spoilers: next });
                      }}
                    />
                  )}
                </div>
              </div>

              <p role="alert" className="mt-3 text-sm empty:hidden">
                {problem}
              </p>
              <Button type="submit" variant="accent" disabled={(rating === null && !didNotFinish) || saving} className="mt-3.5">
                {saving ? "Saving" : "Save"}
              </Button>
              <p className="mt-3 text-sm text-soft">Scores stay hidden until you rate.</p>
            </div>
          </form>
        )}

        {film && saved && rating !== null && (
          <Reveal film={film} rating={rating} saved={saved} choices={choices} answered={answered} onClose={onClose} />
        )}
        {/* Without a rating there is nothing to set beside the Everyone score. */}
        {film && saved && rating === null && <SavedWithoutRating film={film} choices={choices} saved={saved} onClose={onClose} />}
      </div>
    </Dialog>
  );
}

type DetailFieldProps = {
  label: string;
  /** A few quiet words after the label. */
  note?: string;
  name: string;
  value: string;
  maxLength: number;
  placeholder: string;
  onChange: (next: string) => void;
};

/**
 * One short written detail: a labelled line of text, optional, in the person's own words.
 * The browser is told not to suggest earlier answers, because the form remembers nothing.
 */
function DetailField({ label, note, name, value, maxLength, placeholder, onChange }: DetailFieldProps) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm text-soft">
        {label}
        {note && `, ${note}`}
      </span>
      <TextInput
        name={name}
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

/** Step one: search for the film and pick it. */
function PickStep({ onPick }: { onPick: (film: PickedFilm) => void }) {
  // null means the first list has not arrived yet.
  const [films, setFilms] = useState<PickedFilm[] | null>(null);
  const [failed, setFailed] = useState(false);
  const typingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Each search gets a number, so a slow old answer cannot replace a newer one.
  const latest = useRef(0);

  async function search(q: string) {
    const mine = ++latest.current;
    try {
      const found = await findFilmsToLog(q);
      if (mine !== latest.current) return;
      setFilms(found);
      setFailed(false);
    } catch {
      if (mine === latest.current) setFailed(true);
    }
  }

  // The window opens with a first list of films, before the person types anything.
  useEffect(() => {
    findFilmsToLog("").then(
      (found) => {
        // Skip it when the person has already searched for something.
        if (latest.current === 0) setFilms(found);
      },
      () => {
        if (latest.current === 0) setFailed(true);
      },
    );
    return () => clearTimeout(typingTimer.current);
  }, []);

  return (
    <div ref={focusStep}>
      <TextInput
        type="search"
        aria-label="Search films to log"
        placeholder="Search films"
        maxLength={SEARCH_MAX_CHARS}
        autoComplete="off"
        onChange={(event) => {
          const q = event.target.value;
          clearTimeout(typingTimer.current);
          typingTimer.current = setTimeout(() => void search(q), TYPING_PAUSE);
        }}
      />
      <div aria-live="polite" className="mt-3.5 min-h-40">
        {failed ? (
          <p className="text-soft">The search did not load. Check your connection and type again.</p>
        ) : films === null ? (
          <p className="sr-only">Loading films</p>
        ) : films.length === 0 ? (
          <p className="text-soft">No film with that title.</p>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-3">
            {films.map((film) => (
              <li key={film.id}>
                <button
                  type="button"
                  aria-label={`${film.title} (${film.year})`}
                  onClick={() => onPick(film)}
                  className="block w-full cursor-pointer rounded-poster text-left transition-[scale] duration-150 ease-out active:scale-[0.97]"
                >
                  <Poster title={film.title} src={film.poster} color={film.accent} sizes="120px" decorative />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

const numberClass = "block text-[clamp(38px,6vw,58px)] leading-none font-semibold tracking-[-0.03em] tabular-nums";

/** Step three: the person's rating next to the Everyone score, shown only now that they have rated. */
function Reveal({
  film,
  rating,
  saved,
  choices,
  answered,
  onClose,
}: {
  film: PickedFilm;
  rating: number;
  saved: Saved;
  choices: LogChoices;
  /** The site's guess this log answered, or null when it had none for the film. */
  answered: (Entry & Settled) | null;
  onClose: () => void;
}) {
  return (
    <div ref={focusStep} className={`mt-2 ${stepGrid}`}>
      <Poster title={film.title} year={film.year} src={film.poster} color={film.accent} decorative />
      <div>
        <dl className="mt-1 flex flex-wrap gap-x-8 gap-y-3.5">
          <div>
            <dd className={numberClass}>
              <CountUp to={rating} />
            </dd>
            <dt className="mt-1 text-sm text-soft">You</dt>
          </div>
          <div>
            {saved.everyoneScore === null ? (
              <dd className="max-w-[12ch] text-xl leading-tight text-soft">Not enough reviews yet</dd>
            ) : (
              <dd className={`${numberClass} text-everyone`}>
                <CountUp to={saved.everyoneScore} />
              </dd>
            )}
            <dt className="mt-1 text-sm text-soft">Everyone</dt>
          </div>
        </dl>

        {/* A line from no stars to five. The gray dot is Everyone, and the ring slides to the person's rating. */}
        <div aria-hidden="true" className="relative mx-2.5 mt-7 mb-2.5 h-[3px] max-w-[460px] rounded-sm bg-line">
          {saved.everyoneScore !== null && (
            <span
              className="absolute top-1/2 size-4 -translate-1/2 rounded-full bg-everyone"
              style={{ left: `${starFillPercent(saved.everyoneScore)}%` }}
            />
          )}
          <span
            className="track-slide absolute top-1/2 size-5 -translate-1/2 rounded-full bg-bg inset-ring-4 inset-ring-ink"
            style={{ left: `${starFillPercent(rating)}%` }}
          />
        </div>

        {answered && <p className="mt-5 max-w-[44ch] text-pretty">{resultLine(answered)}</p>}
        <p className={`${answered ? "mt-2" : "mt-5"} text-sm text-soft`}>{saved.scored ? savedLine(choices, saved.counted) : NOT_SCORED_YET}</p>
        <Link href={`/films/${film.id}` as Route} onClick={onClose} className={`${buttonClass("accent")} mt-4`}>
          Read reviews
        </Link>
        <p className="sr-only">
          You rated {film.title} {formatScore(rating)} out of 5.
        </p>
      </div>
    </div>
  );
}

/** The last step for a film they did not finish and did not rate: a short word that it is saved, and no scores. */
function SavedWithoutRating({ film, choices, saved, onClose }: { film: PickedFilm; choices: LogChoices; saved: Saved; onClose: () => void }) {
  return (
    <div ref={focusStep} className={`mt-2 ${stepGrid}`}>
      <Poster title={film.title} year={film.year} src={film.poster} color={film.accent} decorative />
      <div>
        <p className="mt-1 text-xl leading-tight font-semibold">Did not finish</p>
        <p className="mt-2 text-sm text-soft">{saved.scored ? savedLine(choices, false) : NOT_SCORED_YET}</p>
        <Link href={`/films/${film.id}` as Route} onClick={onClose} className={`${buttonClass("accent")} mt-4`}>
          Read reviews
        </Link>
      </div>
    </div>
  );
}
