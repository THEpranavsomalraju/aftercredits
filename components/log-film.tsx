"use client";

import Link from "next/link";
import type { Route } from "next";
import { useEffect, useId, useRef, useState, useTransition, type ComponentProps, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { Button, buttonClass, type ButtonVariant } from "@/components/button";
import { CountUp } from "@/components/count-up";
import { Dialog } from "@/components/dialog";
import { TextInput } from "@/components/field";
import { Poster } from "@/components/poster";
import { StarRatingInput, Stars } from "@/components/star-rating";
import { DEFAULT_ACCENT, FILM_CUTS, HOW_WATCHED, LOG_DETAILS_LINE_MAX_CHARS, RATING_MAX, REVIEW_MAX_CHARS, SEARCH_MAX_CHARS } from "@/lib/config";
import { formatScore } from "@/lib/format";
import { reviewsAddress } from "@/lib/reviews/wire";
import { keepRecordSoon } from "@/lib/calls/keep";
import { findEntry, isSettled, resultLine, type Entry, type Settled } from "@/lib/calls/model";
import { recordStore } from "@/lib/calls/store";
import { useFilmSearch } from "@/lib/films/use-film-search";
import { TMDB_SHORT_SOURCE } from "@/lib/scores/everyone";
import {
  detailParts,
  fittingFix,
  readDetails,
  SLOT_NAMES,
  suggestionsFor,
  withMove,
  withSuggestion,
  type DetailPart,
  type DetailSlot,
  type DetailsFix,
} from "@/lib/logs/details";
import { clearDraft, readDraft, writeDraft, type LogDraft } from "@/lib/logs/draft";
import { changeFor, editOf } from "@/lib/logs/edit";
import { marksSpoilers, savedDetailsLine, savedLine, type PickedFilm } from "@/lib/logs/log";
import type { MyLog } from "@/lib/logs/mine";
import { starFillPercent } from "@/lib/ratings";
import { logStore, type ShownAfterSaving } from "@/lib/logs/store";
import { localDay } from "@/lib/saved/model";
import { forgetSavedFilm } from "@/lib/saved/store";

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
 * Puts the keyboard at the start of a step: the search, the stars, or the link once the log is saved.
 * The browser's dialog reads the autofocus mark when the window opens, and
 * focus() covers a step that appears while the window is already open.
 */
function focusStep(step: HTMLElement | null) {
  // A rating that is already chosen comes first, so the arrow keys carry on from it.
  const target =
    step?.querySelector<HTMLElement>("input[type=radio]:checked") ?? step?.querySelector<HTMLElement>("input, a[href]");
  target?.setAttribute("autofocus", "");
  target?.focus();
}

/** The log as it was saved, and what the window shows beside its rating. */
type Saved = { log: MyLog; shown: ShownAfterSaving };

/** What the last step says where logs cannot be scored yet (see `scored` in lib/logs/actions.ts). */
const NOT_SCORED_YET = "Logs don’t count toward any score yet.";

/** What the empty review box asks, here and wherever else a review is written (components/seen-sheet.tsx). */
export const REVIEW_PLACEHOLDER = "What was the film going for? Did it get there? Name a scene that shows it.";

const quietLink =
  "cursor-pointer text-left text-sm text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink";

/** The film of a saved log as the window draws it. A film from a file may have no year, director or color of its own. */
function filmOfLog({ film }: MyLog): PickedFilm {
  return {
    id: film.filmId,
    title: film.title,
    year: film.year ?? 0,
    director: film.director ?? "",
    accent: film.accent ?? DEFAULT_ACCENT,
    ...(film.poster && { poster: film.poster }),
    ...(film.tmdbId !== undefined && { tmdbId: film.tmdbId }),
  };
}

type LogWindowProps = {
  open: boolean;
  film?: PickedFilm;
  /**
   * One of the person's own logs to change (#364). The window opens filled with what that log says, with the day
   * it was watched beside Close, and Save changes that log and no other: a rewatch is a log of its own.
   */
  editing?: MyLog;
  onClose: () => void;
  /** Runs once a change to `editing` is kept, with the log as it is kept. The window has closed by then. */
  onSaved?: (log: MyLog) => void;
};

/**
 * The log window. It reads like the entry it makes: the film, the stars, one line for where and how it was
 * watched, and the review. Saving with only a rating is one action. Then it shows how the rating sits next to
 * the Everyone score.
 *
 * By keyboard: type to search, the arrow keys and Enter pick a film, the arrow keys rate it, Tab moves on, and
 * Enter in the details line, or Ctrl or Cmd with Enter anywhere, saves.
 */
export function LogWindow({ open, film: givenFilm, editing, onClose, onSaved }: LogWindowProps) {
  // An unfinished log from before a reload comes back, unless this window was opened for another film.
  // A saved log starts from what it says, and no draft is read or kept for it.
  const [start] = useState<LogDraft | null>(() => {
    if (editing) return { film: filmOfLog(editing), ...editOf(editing) };
    const draft = readDraft();
    if (!givenFilm || draft?.film.id === givenFilm.id) return draft;
    return { film: givenFilm, rating: null, text: "", detailsLine: "", detailsFix: {}, didNotFinish: false, onlyMe: false, spoilers: false };
  });

  // The log's id, made for one film in this opening of the window. A second press of Save after no answer came back
  // sends the same id, so the log is never saved twice. Another film is another log, so it gets an id of its own:
  // with the old one the account would answer with the first film's log and this one would not be saved.
  const [logId, setLogId] = useState(() => crypto.randomUUID());
  const [film, setFilm] = useState<PickedFilm | null>(start?.film ?? null);
  const [rating, setRating] = useState<number | null>(start?.rating ?? null);
  const [text, setText] = useState(start?.text ?? "");
  // Where and how they watched it, in their own words, and what they corrected in what was understood.
  // It starts empty: nothing is carried over from an earlier log.
  const [detailsLine, setDetailsLine] = useState(start?.detailsLine ?? "");
  const [detailsFix, setDetailsFix] = useState<DetailsFix>(start?.detailsFix ?? {});
  const [didNotFinish, setDidNotFinish] = useState(start?.didNotFinish ?? false);
  const [onlyMe, setOnlyMe] = useState(start?.onlyMe ?? false);
  const [spoilers, setSpoilers] = useState(start?.spoilers ?? false);
  // Only a saved log has its day here. A new log is watched today.
  const [watchedOn, setWatchedOn] = useState(editing?.watchedOn ?? "");
  const hasWords = text.trim() !== "";
  const [saved, setSaved] = useState<Saved | null>(null);
  // What the site had guessed for this film, and the person's own call if they made one, now answered by this log.
  const [answered, setAnswered] = useState<(Entry & Settled) | null>(null);
  const [problem, setProblem] = useState("");
  const [saving, startSaving] = useTransition();
  // A rating is needed, except for a film they did not finish, and for a log a file brought with none.
  const ratingOptional = didNotFinish || (editing !== undefined && editing.rating === undefined && !editing.didNotFinish);
  const canSave = film !== null && (rating !== null || ratingOptional) && !saving;

  /** Keeps the unfinished log in the browser, with whatever just changed. */
  function keepDraft(changes: Partial<LogDraft>) {
    if (editing) return;
    const draft = { film, rating, text, detailsLine, detailsFix, didNotFinish, onlyMe, spoilers, ...changes };
    if (draft.film) writeDraft({ ...draft, film: draft.film });
  }

  function pick(picked: PickedFilm) {
    if (picked.id !== film?.id) setLogId(crypto.randomUUID());
    setFilm(picked);
    keepDraft({ film: picked });
  }

  function pickAgain() {
    setLogId(crypto.randomUUID());
    setFilm(null);
    setProblem("");
    clearDraft();
  }

  /** Saves what changed in the log being edited. The window closes once the change is kept, and stays open with the reason when it is not. */
  function saveChanges(log: MyLog) {
    const change = changeFor(log, { rating, watchedOn: watchedOn || null, text, detailsLine, detailsFix, didNotFinish, onlyMe, spoilers });
    if (change === null) return onClose();
    setProblem("");
    startSaving(async () => {
      const before = logStore.read();
      const result = await logStore.edit(log.id, change);
      if (!result.ok) return setProblem(result.reason);
      // A rating given to a log that had none answers the person's call on the film, as a new log's does.
      void keepRecordSoon(before, logStore.read(), new Date().toISOString());
      onClose();
      onSaved?.(result.log);
    });
  }

  function save() {
    if (!film || !canSave) return;
    if (editing) return saveChanges(editing);
    setProblem("");
    startSaving(async () => {
      // The logs as they are before this one. When they could not be read, `add` says so below.
      await logStore.ready().catch(() => {});
      const before = logStore.read();
      const now = new Date();
      const pressed = now.toISOString();
      const line = detailsLine.trim();
      // The log goes to wherever the person's logs are kept (lib/logs/store.ts), which checks it first.
      // A rating that was not chosen is left out. The details go as the line they were written in: the server
      // sorts it, and what this window showed as understood was a preview of that.
      const result = await logStore.add({
        id: logId,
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
        loggedAt: pressed,
        rating: rating ?? undefined,
        text,
        ...(line && { detailsLine: line }),
        ...(line && Object.keys(detailsFix).length > 0 && { detailsFix }),
        didNotFinish,
        onlyMe,
        spoilers: marksSpoilers({ text, spoilers }),
      });
      // Not saved. The form stays as the person left it, and so does the draft, for a reload or another try.
      if (!result.ok) return setProblem(result.reason);

      clearDraft();
      // Not waited for: the log is saved, whatever comes of taking the film off Want to watch.
      void forgetSavedFilm({ filmId: film.id, tmdbId: film.tmdbId });
      // A rating answers the site's guess for this film, and the person's call if they made one.
      // The last step says how it came out. An entry settled before this press is old news.
      await keepRecordSoon(before, logStore.read(), pressed);
      const entry = findEntry(recordStore.read(), result.log.film);
      if (entry && isSettled(entry) && entry.settled.at >= pressed) setAnswered(entry);
      setSaved({ log: result.log, shown: result.shown });
    });
  }

  const title = saved ? "Saved to your log" : editing ? `Edit your log of ${editing.film.title}` : film ? film.title : "What did you watch?";
  // Beside Close: nothing while picking, the day while writing, and the word that it is saved after.
  const head = saved ? (
    <h2 className="font-semibold">Saved to your log</h2>
  ) : editing ? (
    <label className="flex items-center gap-x-2.5 text-sm text-soft">
      Watched on
      <input
        type="date"
        name="watchedOn"
        value={watchedOn}
        // The day on the person's own calendar. The server allows for a calendar that is a day ahead of its own.
        max={localDay(new Date())}
        onChange={(event) => setWatchedOn(event.target.value)}
        className="min-h-11 cursor-text rounded-button bg-transparent px-1 text-ink tabular-nums"
      />
    </label>
  ) : film ? (
    <p className="flex flex-wrap items-center gap-x-4 text-sm text-soft">
      Today
      {!givenFilm && (
        <button type="button" onClick={pickAgain} className={`min-h-11 ${quietLink}`}>
          Pick another film
        </button>
      )}
    </p>
  ) : (
    <span />
  );

  return (
    // Inside the window, stars and the main button take the film's color.
    <Dialog open={open} onClose={onClose} title={title} head={head} sheet style={film ? ({ "--accent": film.accent } as CSSProperties) : undefined}>
      {!film && <PickStep onPick={pick} />}

      {film && !saved && (
        <form
          ref={focusStep}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
            event.preventDefault();
            save();
          }}
        >
          <FilmHeader film={film} heading>
            <div className="mt-2 flex flex-wrap items-center gap-x-[18px]">
              <StarRatingInput
                name="rating"
                value={rating}
                // The stars stay, but a film they did not finish can be saved without them.
                label={ratingOptional ? "Your rating (optional)" : "Your rating"}
                onChange={(next) => {
                  setRating(next);
                  keepDraft({ rating: next });
                }}
              />
              <Tick
                label="Did not finish"
                checked={didNotFinish}
                onChange={(next) => {
                  setDidNotFinish(next);
                  keepDraft({ didNotFinish: next });
                }}
              />
              {didNotFinish && rating !== null && (
                <button
                  type="button"
                  onClick={() => {
                    setRating(null);
                    keepDraft({ rating: null });
                  }}
                  className={`min-h-11 ${quietLink}`}
                >
                  Clear rating
                </button>
              )}
            </div>
          </FilmHeader>

          <DetailsLine
            line={detailsLine}
            fix={detailsFix}
            onChange={(line, fix) => {
              setDetailsLine(line);
              setDetailsFix(fix);
              keepDraft({ detailsLine: line, detailsFix: fix });
            }}
            onEnter={save}
          />

          <GrowingTextarea
            name="text"
            value={text}
            maxLength={REVIEW_MAX_CHARS}
            aria-label="Your review"
            placeholder={REVIEW_PLACEHOLDER}
            className="min-h-[6.2em] font-read text-xl leading-[1.55]"
            onChange={(event) => {
              setText(event.target.value);
              keepDraft({ text: event.target.value });
            }}
          />

          <p role="alert" className="mt-3 text-sm empty:hidden">
            {problem}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-5">
            <Tick
              label="Only you can see this"
              checked={onlyMe}
              onChange={(next) => {
                setOnlyMe(next);
                keepDraft({ onlyMe: next });
              }}
            />
            {/* Only once something is written: with no words there is nothing to cover. */}
            {hasWords && (
              <Tick
                label="Mark as spoiler"
                checked={spoilers}
                className="animate-[settle_0.15s_ease-out_both]"
                onChange={(next) => {
                  setSpoilers(next);
                  keepDraft({ spoilers: next });
                }}
              />
            )}
            <Button type="submit" variant="accent" disabled={!canSave} className="ml-auto min-w-28">
              {saving ? "Saving" : "Save"}
            </Button>
          </div>
        </form>
      )}

      {film && saved && (
        <SavedStep film={film} saved={saved} answered={answered} onClose={onClose} />
      )}
    </Dialog>
  );
}

/** The film at the top of the window: its poster, its title and credit, and whatever goes under them. */
export function FilmHeader({ film, heading = false, children }: { film: PickedFilm; heading?: boolean; children: ReactNode }) {
  const Title = heading ? "h2" : "p";
  return (
    <div className="mt-1.5 grid grid-cols-[84px_minmax(0,1fr)] items-end gap-[18px] max-[519px]:grid-cols-[68px_minmax(0,1fr)] max-[519px]:items-start max-[519px]:gap-3.5">
      <Poster title={film.title} year={film.year} src={film.poster} color={film.accent} sizes="84px" decorative />
      <div>
        <Title className="text-2xl leading-[1.15] font-semibold tracking-[-0.01em] text-balance max-[519px]:text-[21px]">{film.title}</Title>
        <p className="mt-[3px] text-sm text-soft">{[film.year, film.director].filter(Boolean).join(", ")}</p>
        {children}
      </div>
    </div>
  );
}

/** A small tick with its words: the calm home for a yes or no. */
export function Tick({ label, checked, onChange, className = "" }: { label: string; checked: boolean; onChange: (next: boolean) => void; className?: string }) {
  return (
    <label
      className={`inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm whitespace-nowrap text-soft transition-colors duration-150 ease-out hover:text-ink has-checked:text-ink has-focus-visible:rounded-sm has-focus-visible:outline-2 has-focus-visible:outline-offset-3 has-focus-visible:outline-accent ${className}`}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="grid size-4 shrink-0 cursor-pointer appearance-none place-items-center rounded-sm border-[1.5px] border-soft/60 checked:border-ink checked:bg-ink focus-visible:outline-none! after:hidden after:h-[4.5px] after:w-2 after:-translate-y-px after:-rotate-45 after:border-b-2 after:border-l-2 after:border-bg checked:after:block"
      />
      {label}
    </label>
  );
}

/**
 * A text box with no frame that is as tall as what is written in it. A hidden copy of the words sits in the
 * same grid cell and gives the cell its height, so nothing is measured in script.
 */
export function GrowingTextarea({ className = "", value, ref, ...props }: ComponentProps<"textarea"> & { value: string }) {
  const shape = `[grid-area:1/1] wrap-anywhere whitespace-pre-wrap ${className}`;
  return (
    <div className="grid">
      {/* The space keeps a last empty line as tall as a line. */}
      <div aria-hidden="true" className={`invisible ${shape}`}>
        {value}{" "}
      </div>
      <textarea
        ref={ref}
        value={value}
        className={`resize-none overflow-hidden bg-transparent placeholder:text-soft/70 focus-visible:outline-none! ${shape}`}
        {...props}
      />
    </div>
  );
}

type DetailsLineProps = {
  line: string;
  fix: DetailsFix;
  /** The line as it is now, with the corrections that still fit it. */
  onChange: (line: string, fix: DetailsFix) => void;
  /** Enter in the line saves the log. */
  onEnter: () => void;
};

/**
 * One line for where and how the film was watched, in the person's own words. Nothing in it is a fixed choice.
 *
 * While they type, a few phrases are offered under it, and pressing one writes it into the line. Left alone, the
 * line shows what was understood of it, part by part. Each part is a button with a small menu to move it or to
 * say the guess was wrong. Back in the line, their own words return. The server sorts the same line the same way
 * when the log is saved (lib/logs/details.ts).
 */
function DetailsLine({ line, fix, onChange, onEnter }: DetailsLineProps) {
  const field = useRef<HTMLTextAreaElement>(null);
  const readback = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState(false);
  /** Which part's menu is open, counted from the first. */
  const [menuAt, setMenuAt] = useState<number | null>(null);
  /** Which part takes the keyboard once the parts are drawn again after a correction. */
  const focusPart = useRef<number | null>(null);

  const reading = readDetails(line, fix);
  const parts = detailParts(reading);
  // Left alone with something understood, the line tidies itself into its parts.
  const tidy = !focused && parts.length > 0;
  const suggestions = focused ? suggestionsFor(line, reading.sorted) : [];

  // After every draw, because a correction changes which parts there are.
  useEffect(() => {
    if (focusPart.current === null) return;
    const buttons = readback.current?.querySelectorAll<HTMLElement>("[data-part]");
    (buttons?.[Math.min(focusPart.current, buttons.length - 1)] ?? field.current)?.focus();
    focusPart.current = null;
  });

  // A press anywhere else closes the open menu.
  useEffect(() => {
    if (menuAt === null) return;
    const close = (event: PointerEvent) => {
      if (!(event.target as HTMLElement).closest("[data-part-menu]")) setMenuAt(null);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [menuAt]);

  /** One correction made in a menu. The parts are drawn again, and the keyboard stays with them. */
  function correct(next: DetailsFix, at: number) {
    onChange(line, fittingFix(line, next));
    setMenuAt(null);
    focusPart.current = at;
  }

  return (
    <>
      <div
        className="relative mt-[18px] min-h-7"
        // A press on the tidied line, away from its parts, goes back to the words.
        onClick={(event) => {
          if (!(event.target as HTMLElement).closest("button")) field.current?.focus();
        }}
      >
        <div className={tidy ? "pointer-events-none absolute inset-0 overflow-hidden opacity-0" : ""}>
          <GrowingTextarea
            ref={field}
            rows={1}
            name="detailsLine"
            value={line}
            maxLength={LOG_DETAILS_LINE_MAX_CHARS}
            aria-label="Where and how you watched it"
            placeholder="Where and how did you watch it?"
            autoComplete="off"
            className="leading-normal"
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onChange={(event) => {
              // One line: a pasted line break becomes a space.
              const next = event.target.value.replace(/\s*[\r\n]+\s*/g, " ");
              onChange(next, fittingFix(next, fix));
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.metaKey || event.ctrlKey) return;
              event.preventDefault();
              onEnter();
            }}
          />
        </div>
        {/* Always there for the keyboard and a screen reader, and drawn once the line is left alone. */}
        <div ref={readback} role="group" aria-label="What was understood" className={tidy ? "animate-[settle_0.15s_ease-out_both] flex cursor-text flex-wrap gap-x-3.5" : "sr-only"}>
          {parts.map((part, at) => (
            <Part
              key={`${part.kind}:${part.words}:${at}`}
              part={part}
              open={menuAt === at}
              onToggle={() => setMenuAt(menuAt === at ? null : at)}
              onClose={() => setMenuAt(null)}
              onCorrect={(next) => correct(next, at)}
              line={line}
              fix={fix}
            />
          ))}
        </div>
      </div>

      {/* Phrases to press, never a required choice. Pressing one keeps the keyboard in the line. */}
      <div
        role="group"
        aria-label="Suggestions"
        className="mt-0.5 flex flex-wrap gap-x-4 empty:hidden max-[519px]:-mx-[18px] max-[519px]:flex-nowrap max-[519px]:overflow-x-auto max-[519px]:px-[18px] max-[519px]:[scrollbar-width:none]"
        onMouseDown={(event) => event.preventDefault()}
      >
        {suggestions.map((suggestion) => (
          <button
            key={suggestion.label}
            type="button"
            tabIndex={-1}
            onClick={() => {
              const next = withSuggestion(line, suggestion);
              onChange(next, fittingFix(next, fix));
              field.current?.focus();
            }}
            className="min-h-9 cursor-pointer text-sm whitespace-nowrap text-soft transition-colors duration-150 ease-out hover:text-ink pointer-coarse:min-h-11"
          >
            {suggestion.label}
          </button>
        ))}
      </div>
      <div className={`mt-2.5 mb-3.5 h-px transition-colors duration-150 ease-out ${focused ? "bg-ink" : "bg-line"}`} />
    </>
  );
}

type PartProps = {
  part: DetailPart;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onCorrect: (next: DetailsFix) => void;
  line: string;
  fix: DetailsFix;
};

/** Where a written part can go, in the order its menu offers them. */
const MOVE_TO: DetailSlot[] = ["where", "watchedWith", "versionNote"];

/** One choice in a part's menu. */
type Choice = { label: string; checked?: boolean; fix: DetailsFix };

/** What can be done with one part: another choice of the same kind, another column for its words, or "this guess was wrong". */
function choicesFor(part: DetailPart, line: string, fix: DetailsFix): { choices: Choice[]; undo?: Choice } {
  // What the line says by itself. Choosing that again takes the correction away.
  const written = readDetails(line).sorted;
  if (part.kind === "howWatched") {
    const { howWatched, ...rest } = fix;
    void howWatched;
    return {
      choices: HOW_WATCHED.map(({ id, label }) => ({ label, checked: id === part.id, fix: id === written.howWatched ? rest : { ...rest, howWatched: id } })),
      undo: { label: "Not how I watched it", fix: { ...rest, howWatched: null } },
    };
  }
  if (part.kind === "cut") {
    const { cut, ...rest } = fix;
    void cut;
    return {
      choices: FILM_CUTS.map(({ id, label }) => ({ label, checked: id === part.id, fix: id === written.cut ? rest : { ...rest, cut: id } })),
      undo: { label: "Not a cut", fix: { ...rest, cut: null } },
    };
  }
  if (part.kind === "rewatch") return { choices: [], undo: { label: "Not a rewatch", fix: { ...fix, rewatch: false } } };
  return {
    choices: MOVE_TO.map((slot) => ({ label: SLOT_NAMES[slot], checked: slot === part.slot, fix: withMove(line, fix, part.text, slot) })),
  };
}

/** One part of what was understood, as a button, and its menu while that is open. */
function Part({ part, open, onToggle, onClose, onCorrect, line, fix }: PartProps) {
  const button = useRef<HTMLButtonElement>(null);
  const isPrivate = part.kind === "piece" && part.slot === "watchedWith";
  // A part left unsorted reads like any other words, so a screen reader is told what it was taken for.
  const isNote = part.kind === "piece" && part.slot === "versionNote";
  const { choices, undo } = choicesFor(part, line, fix);

  /** Keeps the menu inside the window, and puts the keyboard on the choice that is ticked. */
  function place(menu: HTMLDivElement | null) {
    const frame = menu?.closest("dialog")?.getBoundingClientRect();
    if (!menu || !frame) return;
    // Two yes-or-no questions about rectangles in the same space, so the enlarged page on a big screen changes nothing.
    if (menu.getBoundingClientRect().right > frame.right - 12) menu.classList.add("right-0", "left-auto");
    if (menu.getBoundingClientRect().bottom > frame.bottom - 8) menu.classList.add("bottom-full", "top-auto");
    (menu.querySelector<HTMLElement>("[aria-checked=true]") ?? menu.querySelector<HTMLElement>("button"))?.focus();
  }

  function onMenuKey(event: KeyboardEvent<HTMLDivElement>) {
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>("button")];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      items[(at + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus();
    }
    if (event.key === "Escape") {
      // The menu closes, and the window stays open.
      event.preventDefault();
      event.stopPropagation();
      onClose();
      button.current?.focus();
    }
    if (event.key === "Tab") onClose();
  }

  const item = "flex min-h-[38px] w-full cursor-pointer items-center justify-between gap-4 rounded-poster px-2.5 text-left text-sm hover:bg-line focus-visible:bg-line focus-visible:outline-none!";

  return (
    <span data-part-menu className="relative inline-flex">
      <button
        ref={button}
        type="button"
        data-part
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={onToggle}
        // The name starts with the words on screen, for someone who speaks to their computer.
        aria-label={`${part.words}${isPrivate ? " only you see this" : ""}${isNote ? ", version note" : ""}. Change`}
        className="group min-h-7 cursor-pointer text-left pointer-coarse:min-h-11"
      >
        <span className="underline decoration-soft/55 decoration-dotted underline-offset-4 group-hover:decoration-ink">{part.words}</span>
        {isPrivate && <span className="text-sm text-soft"> only you see this</span>}
      </button>
      {open && (
        <div
          ref={place}
          role="menu"
          aria-label={part.words}
          onKeyDown={onMenuKey}
          className="animate-[settle_0.15s_ease-out_both] absolute top-full left-0 z-10 min-w-[190px] rounded-lg border border-line bg-raised p-[5px] shadow-[0_10px_30px_rgb(0_0_0/0.5)]"
        >
          {choices.map((choice) => (
            <button key={choice.label} type="button" role="menuitemradio" aria-checked={Boolean(choice.checked)} onClick={() => onCorrect(choice.fix)} className={item}>
              {choice.label}
              {choice.checked && <span aria-hidden="true" className="h-[5px] w-[9px] -rotate-45 border-b-2 border-l-2 border-ink" />}
            </button>
          ))}
          {choices.length > 0 && undo && <hr className="my-[5px] border-line" />}
          {undo && (
            <button type="button" role="menuitem" onClick={() => onCorrect(undo.fix)} className={item}>
              {undo.label}
            </button>
          )}
        </div>
      )}
    </span>
  );
}

/**
 * Step one: search for the film and pick it. By keyboard: type, the arrow keys move through what was found,
 * and Enter picks. After a keystroke the arrows and Enter wait for the films that answer it: the ones still
 * on screen are for what was typed before.
 */
function PickStep({ onPick }: { onPick: (film: PickedFilm) => void }) {
  const { films, more, failed, loading, stale, typed, showMore, tryAgain } = useFilmSearch();
  const listId = useId();
  const list = useRef<HTMLUListElement>(null);
  const [chosen, setChosen] = useState(0);
  const found = films ?? [];
  const at = Math.min(chosen, found.length - 1);

  function move(by: number) {
    if (found.length === 0) return;
    const next = (at + by + found.length) % found.length;
    setChosen(next);
    list.current?.children[next]?.scrollIntoView({ block: "nearest" });
  }

  return (
    <div ref={focusStep}>
      <h2 className="sr-only">What did you watch?</h2>
      <TextInput
        type="search"
        role="combobox"
        aria-expanded={found.length > 0}
        aria-controls={listId}
        aria-activedescendant={found.length > 0 ? `${listId}-${at}` : undefined}
        aria-autocomplete="list"
        aria-label="Search films to log"
        placeholder="Search title or director"
        maxLength={SEARCH_MAX_CHARS}
        autoComplete="off"
        onChange={(event) => {
          setChosen(0);
          typed(event.target.value);
        }}
        onKeyDown={(event) => {
          if (stale) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            move(event.key === "ArrowDown" ? 1 : -1);
          }
          if (event.key === "Enter" && found[at]) {
            event.preventDefault();
            onPick(found[at]);
          }
        }}
      />
      <div className={`mt-2 min-h-40 transition-opacity duration-150 ease-out ${loading && films !== null ? "opacity-50" : ""}`}>
        <div aria-live="polite">
          {failed ? (
            <p className="mt-1.5 text-soft">The search didn&rsquo;t load.</p>
          ) : films === null ? (
            <p className="sr-only">Loading films</p>
          ) : (
            films.length === 0 && <p className="mt-1.5 text-soft">No films match.</p>
          )}
        </div>
        {failed && (
          <Button variant="quiet" className="mt-3" onClick={tryAgain}>
            Try again
          </Button>
        )}
        <ul ref={list} id={listId} role="listbox" aria-label="Films" aria-busy={loading || stale} hidden={failed || found.length === 0}>
          {found.map((film, index) => (
            <li
              key={film.id}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === at}
              onClick={() => onPick(film)}
              onPointerMove={() => index !== at && setChosen(index)}
              className="flex min-h-[52px] cursor-pointer items-center gap-3 rounded-button px-2 py-1.5 aria-selected:bg-raised"
            >
              <span className="w-[26px] shrink-0">
                <Poster title={film.title} src={film.poster} color={film.accent} sizes="26px" decorative />
              </span>
              <span>
                {film.title} <span className="text-sm text-soft">{[film.year, film.director].filter(Boolean).join(", ")}</span>
              </span>
            </li>
          ))}
        </ul>
        {more && !failed && (
          <Button variant="quiet" className="mt-3" onClick={showMore}>
            Show more
          </Button>
        )}
      </div>
    </div>
  );
}

const numberClass = "block text-[40px] leading-none font-semibold tracking-[-0.03em] tabular-nums";

type SavedStepProps = {
  film: PickedFilm;
  saved: Saved;
  /** The site's guess this log answered, or null when it had none for the film. */
  answered: (Entry & Settled) | null;
  onClose: () => void;
};

/**
 * The last step: the entry as it was saved, and under it the person's rating next to the Everyone score, shown
 * only now that they have rated. Without a rating there is nothing to set beside that score, so there is none.
 */
function SavedStep({ film, saved, answered, onClose }: SavedStepProps) {
  const { log, shown } = saved;
  const rating = log.rating ?? null;
  // "" for a kept guess with no call while the Your taste score is hidden: there is nothing to say of it.
  const result = answered && rating !== null ? resultLine(answered) : "";
  // The details as the account sorted them. This is the person's own log, so it says who they were with.
  const details = savedDetailsLine(log);
  const counts = shown.scored ? savedLine(log, rating !== null && shown.counted) : NOT_SCORED_YET;

  return (
    <div ref={focusStep}>
      <FilmHeader film={film}>
        <div className="mt-2 flex items-center gap-x-[18px] text-sm text-soft">
          {rating !== null && (
            <span className="text-[22px] leading-none">
              <Stars rating={rating} />
            </span>
          )}
          Today
        </div>
      </FilmHeader>
      {details && <p className="mt-3.5 text-sm wrap-anywhere text-soft">{details}</p>}
      {/* Review text is always rendered as text, never as HTML. */}
      {log.text && <blockquote className="mt-2.5 line-clamp-3 font-read text-[19px] leading-normal wrap-anywhere">{log.text}</blockquote>}

      {rating !== null && (
        <div className="mt-5 border-t border-line pt-[18px]">
          <dl className="mt-1 flex flex-wrap gap-x-8 gap-y-3.5">
            <div>
              <dd className={numberClass}>
                <CountUp to={rating} />
              </dd>
              <dt className="mt-1 text-sm text-soft">You</dt>
            </div>
            <div>
              {shown.everyoneScore === null ? (
                <dd className="max-w-[12ch] text-xl leading-tight text-soft">Not enough ratings yet</dd>
              ) : (
                <dd className={`${numberClass} text-everyone`}>
                  <CountUp to={shown.everyoneScore} />
                </dd>
              )}
              <dt className="mt-1 text-sm text-soft">
                Everyone
                {shown.everyoneFromTmdb && <>, {TMDB_SHORT_SOURCE}</>}
              </dt>
            </div>
          </dl>

          {/* A line from no stars to five. The gray dot is Everyone, and the ring slides to the person's rating. */}
          <div aria-hidden="true" className="relative mx-2.5 mt-7 mb-2.5 h-[3px] max-w-[460px] rounded-sm bg-line">
            {shown.everyoneScore !== null && (
              <span
                className="absolute top-1/2 size-4 -translate-1/2 rounded-full bg-everyone"
                style={{ left: `${starFillPercent(shown.everyoneScore)}%` }}
              />
            )}
            <span
              className="track-slide absolute top-1/2 size-5 -translate-1/2 rounded-full bg-bg inset-ring-4 inset-ring-ink"
              style={{ left: `${starFillPercent(rating)}%` }}
            />
          </div>
        </div>
      )}

      {result && <p className="mt-3.5 max-w-[44ch] text-pretty">{result}</p>}
      <p className={`${result ? "mt-2" : "mt-3.5"} text-sm text-soft empty:hidden`}>{counts}</p>
      {/* A review just saved sits in Reviews until the check has answered, so that is the tab the link opens. */}
      <Link href={reviewsAddress(`/films/${film.id}`) as Route} onClick={onClose} className={`${buttonClass("accent")} mt-[18px]`}>
        Read reviews
      </Link>
      {rating !== null && (
        <p className="sr-only">
          You rated {film.title} {formatScore(rating)} out of {RATING_MAX}.
        </p>
      )}
    </div>
  );
}
