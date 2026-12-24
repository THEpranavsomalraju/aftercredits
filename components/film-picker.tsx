"use client";

import { CheckIcon } from "@phosphor-icons/react";
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button } from "@/components/button";
import { TextInput } from "@/components/field";
import { Poster } from "@/components/poster";
import { SEARCH_MAX_CHARS } from "@/lib/config";
import type { ListedFilm } from "@/lib/films/types";
import { useFilmSearch } from "@/lib/films/use-film-search";
import type { FilmToSave } from "@/lib/saved/model";

/** "The Long Quiet, 1974", or only the title when the year is not known. */
export function nameOf(film: FilmToSave): string {
  return film.year === undefined ? film.title : `${film.title}, ${film.year}`;
}

/** A film from the search, as a double bill or a favourite keeps it. Every film the search gives has a page here. */
function toKeptFilm(film: ListedFilm): FilmToSave {
  return {
    filmId: film.id,
    title: film.title,
    inCatalogue: true,
    year: film.year,
    poster: film.poster,
    accent: film.accent,
    tmdbId: film.tmdbId,
  };
}

/**
 * Puts the keyboard at the start of a step: its first field, or its first button.
 * The browser's dialog reads the autofocus mark when the window opens, and
 * focus() covers a step that appears while the window is already open.
 */
export function focusStep(step: HTMLElement | null) {
  const target = step?.querySelector<HTMLElement>("input, textarea") ?? step?.querySelector<HTMLElement>("a[href], button");
  target?.setAttribute("autofocus", "");
  target?.focus();
}

type FilmPickerProps = {
  /** What the search field is for, read out by a screen reader. */
  label: string;
  /** A few words above the search that name the step, when the window has more than one. */
  intro?: string;
  /** Why a film cannot be picked, in a few words, or null when it can. */
  whyNot?: (film: FilmToSave) => string | null;
  /**
   * Give this when films are picked one after another and stay picked: each poster is then
   * a switch, ticked while this is true for its film, and pressing a ticked one calls onPick again.
   */
  isPicked?: (film: FilmToSave) => boolean;
  /** `found` is the film as the search gave it, which names a director when the search knows one. */
  onPick: (film: FilmToSave, found: ListedFilm) => void;
  /** False when the window puts the keyboard somewhere else to start with. */
  takesFocus?: boolean;
};

type FilmSearchProps = {
  /** What the search field is for, read out by a screen reader. */
  label: string;
  /** A few words above the search that name the step, when the window has more than one. */
  intro?: string;
  /** What to draw for one film: a button with its poster in it. */
  children: (film: ListedFilm) => ReactNode;
  /** False when the window puts the keyboard somewhere else to start with. */
  takesFocus?: boolean;
};

/**
 * A search of every film, and what it finds as a grid of posters. The log window and the film pickers
 * are both this. The films shown stay, dimmed, while the next ones load, so nothing jumps.
 *
 * From the field, the down and up arrows go through the films found and Enter presses the one marked, so a film
 * can be picked without the keyboard leaving the field. After a keystroke the arrows and Enter wait for the films
 * that answer it: the ones still on screen are for what was typed before.
 */
export function FilmSearch({ label, intro, children, takesFocus = true }: FilmSearchProps) {
  const { films, more, failed, loading, stale, typed, showMore, tryAgain } = useFilmSearch();
  // The place of the film the arrow keys have marked, or null when none is.
  const [marked, setMarked] = useState<number | null>(null);
  const found = useRef<HTMLUListElement>(null);
  const foundId = useId();
  const markedId = (at: number) => `${foundId}-${at}`;
  const isMarked = marked !== null && films !== null && marked < films.length;

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!films || films.length === 0 || stale || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = isMarked ? Math.max(0, Math.min(films.length - 1, marked + step)) : step === 1 ? 0 : films.length - 1;
      setMarked(next);
      found.current?.children[next]?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" && isMarked) {
      event.preventDefault();
      found.current?.children[marked]?.querySelector("button")?.click();
    }
  }

  return (
    <div ref={takesFocus ? focusStep : undefined}>
      {intro && <p className="mb-2.5 text-sm text-soft">{intro}</p>}
      <TextInput
        type="search"
        aria-label={label}
        aria-controls={foundId}
        aria-activedescendant={isMarked ? markedId(marked) : undefined}
        placeholder="Search title or director"
        maxLength={SEARCH_MAX_CHARS}
        autoComplete="off"
        onKeyDown={onKeyDown}
        onChange={(event) => {
          // Other films are on their way, so the mark would be on a film that is about to go.
          setMarked(null);
          typed(event.target.value);
        }}
      />
      <div
        aria-live="polite"
        aria-busy={loading || stale}
        className={`mt-3.5 min-h-40 transition-opacity duration-150 ease-out ${loading && films !== null ? "opacity-50" : ""}`}
      >
        {failed ? (
          <>
            <p className="text-soft">The search didn&rsquo;t load.</p>
            <Button variant="quiet" className="mt-3" onClick={tryAgain}>
              Try again
            </Button>
          </>
        ) : films === null ? (
          <p className="sr-only">Loading films</p>
        ) : films.length === 0 ? (
          <p className="text-soft">No films match.</p>
        ) : (
          <>
            <ul ref={found} id={foundId} className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-3">
              {films.map((film, at) => (
                <li
                  key={film.id}
                  id={markedId(at)}
                  // The mark of the arrow keys: the same outline the browser draws around what has the keyboard.
                  className={`rounded-poster ${marked === at ? "outline-2 outline-offset-2 outline-ink" : ""}`}
                >
                  {children(film)}
                </li>
              ))}
            </ul>
            {more && (
              <Button variant="quiet" className="mt-4" onClick={showMore}>
                Show more
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/**
 * The film search, with each film kept the way a double bill or a favourite keeps it.
 * Double bills and favourites both pick their films with it.
 */
export function FilmPicker({ label, intro, whyNot, isPicked, onPick, takesFocus }: FilmPickerProps) {
  return (
    <FilmSearch label={label} intro={intro} takesFocus={takesFocus}>
      {(found) => {
        const film = toKeptFilm(found);
        // TMDB's lists name no director, so most films here have none to say.
        const name = found.director ? `${nameOf(film)}, directed by ${found.director}` : nameOf(film);
        const picked = isPicked?.(film) ?? false;
        // A picked film can always be pressed again, to take it back.
        const reason = picked ? null : (whyNot?.(film) ?? null);
        return (
          <button
            type="button"
            aria-label={reason ? `${name}, ${reason}` : name}
            aria-pressed={isPicked ? picked : undefined}
            title={reason ? `${film.title}: ${reason}` : undefined}
            disabled={reason !== null}
            onClick={() => onPick(film, found)}
            className="relative block w-full cursor-pointer rounded-poster text-left transition-[scale] duration-150 ease-out active:scale-[0.97] disabled:cursor-default disabled:opacity-30"
          >
            <Poster title={film.title} src={film.poster} color={film.accent} sizes="120px" decorative />
            {picked && (
              // A white edge and a tick: the mark of a picked film, the same white as a saved one.
              <span aria-hidden="true" className="absolute inset-0 rounded-poster inset-ring-2 inset-ring-ink">
                <span className="absolute top-2 right-2 grid size-7 place-items-center rounded-full bg-ink text-bg">
                  <CheckIcon weight="bold" className="size-4" />
                </span>
              </span>
            )}
          </button>
        );
      }}
    </FilmSearch>
  );
}
