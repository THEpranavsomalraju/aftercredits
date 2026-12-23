"use client";

import { CheckIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { TextInput } from "@/components/field";
import { Poster } from "@/components/poster";
import { SEARCH_MAX_CHARS } from "@/lib/config";
import { findFilmsToLog } from "@/lib/logs/actions";
import type { PickedFilm } from "@/lib/logs/log";
import type { FilmToSave } from "@/lib/saved/model";

// How long to wait after the last keystroke before searching, in milliseconds.
const TYPING_PAUSE = 250;

/** "The Long Quiet, 1974", or only the title when the year is not known. */
export function nameOf(film: FilmToSave): string {
  return film.year === undefined ? film.title : `${film.title}, ${film.year}`;
}

/** A film from the search, as a double bill or a favourite keeps it. Every film the search gives has a page here. */
function toKeptFilm(film: PickedFilm): FilmToSave {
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
  onPick: (film: FilmToSave) => void;
};

/**
 * A search and the films it finds, as posters to press. It is the search the log window uses.
 * Double bills and favourites both pick their films with it.
 */
export function FilmPicker({ label, intro, whyNot, isPicked, onPick }: FilmPickerProps) {
  // null means the first films have not arrived yet.
  const [films, setFilms] = useState<FilmToSave[] | null>(null);
  const [failed, setFailed] = useState(false);
  const typingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Each search gets a number, so a slow old answer cannot replace a newer one.
  const latest = useRef(0);

  async function search(q: string) {
    const mine = ++latest.current;
    try {
      const found = await findFilmsToLog(q);
      if (mine !== latest.current) return;
      setFilms(found.map(toKeptFilm));
      setFailed(false);
    } catch {
      if (mine === latest.current) setFailed(true);
    }
  }

  // The step opens with a first set of films, before the person types anything.
  useEffect(() => {
    findFilmsToLog("").then(
      (found) => {
        // Skip it when the person has already searched for something.
        if (latest.current === 0) setFilms(found.map(toKeptFilm));
      },
      () => {
        if (latest.current === 0) setFailed(true);
      },
    );
    return () => clearTimeout(typingTimer.current);
  }, []);

  return (
    <div ref={focusStep}>
      {intro && <p className="mb-2.5 text-sm text-soft">{intro}</p>}
      <TextInput
        type="search"
        aria-label={label}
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
          <p className="text-soft">The search didn&rsquo;t load. Type it again.</p>
        ) : films === null ? (
          <p className="sr-only">Loading films</p>
        ) : films.length === 0 ? (
          <p className="text-soft">No film with that title.</p>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-3">
            {films.map((film) => {
              const picked = isPicked?.(film) ?? false;
              // A picked film can always be pressed again, to take it back.
              const reason = picked ? null : (whyNot?.(film) ?? null);
              return (
                <li key={film.filmId}>
                  <button
                    type="button"
                    aria-label={reason ? `${nameOf(film)}, ${reason}` : nameOf(film)}
                    aria-pressed={isPicked ? picked : undefined}
                    title={reason ? `${film.title}: ${reason}` : undefined}
                    disabled={reason !== null}
                    onClick={() => onPick(film)}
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
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
