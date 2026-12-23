"use client";

import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/button";
import { TextInput } from "@/components/field";
import { Poster } from "@/components/poster";
import { Stars } from "@/components/star-rating";
import { SEARCH_MAX_CHARS } from "@/lib/config";
import { searchFilmsToFix } from "@/lib/import/actions";
import type { MatchedFilm } from "@/lib/import/match";

/** What the person decided about a film that was not found: the film it really is, or to leave it out. */
export type Fix = MatchedFilm | "skipped";

const textButton =
  "min-h-11 min-w-11 cursor-pointer rounded-xs text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink sm:min-h-9";

type UnmatchedFilmProps = {
  /** The film as the export names it. `rating` is null when the person did not rate it. */
  film: { title: string; year: number | null; rating: number | null };
  /** Where the film comes from when it is not one the person logged, in place of its rating: "Saved for later". */
  from?: string;
  /** Undefined while the person has not decided. */
  fix: Fix | undefined;
  onFix: (fix: Fix | undefined) => void;
  /** The word on the button that leaves the film out. */
  skipLabel?: string;
};

/** One film from the export that TMDB did not have under that title and year, with a search to find it by hand. */
export function UnmatchedFilm({ film, from, fix, onFix, skipLabel = "Skip" }: UnmatchedFilmProps) {
  const [searching, setSearching] = useState(false);
  const name = film.year === null ? film.title : `${film.title} (${film.year})`;

  return (
    <li className="border-b border-line py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1">
        <div className="min-w-0">
          <p className={`font-semibold [overflow-wrap:anywhere] ${fix === "skipped" ? "text-soft" : ""}`}>{name}</p>
          <p className="text-sm text-soft">
            {fix === "skipped" && "Skipped. It will not be kept."}
            {fix && fix !== "skipped" && `Matched to ${nameOf(fix)}.`}
            {!fix && film.rating !== null && <Stars rating={film.rating} />}
            {!fix && film.rating === null && (from ?? "Not rated")}
          </p>
        </div>

        <div className="flex items-center gap-x-5">
          {fix ? (
            <button
              type="button"
              className={textButton}
              aria-label={`${fix === "skipped" ? "Put back" : "Change"} ${name}`}
              onClick={() => {
                onFix(undefined);
                setSearching(fix !== "skipped");
              }}
            >
              {fix === "skipped" ? "Put back" : "Change"}
            </button>
          ) : (
            <>
              {!searching && (
                <Button variant="quiet" aria-label={`Find it: ${name}`} onClick={() => setSearching(true)}>
                  Find it
                </Button>
              )}
              <button type="button" className={textButton} aria-label={`${skipLabel} ${name}`} onClick={() => onFix("skipped")}>
                {skipLabel}
              </button>
            </>
          )}
        </div>
      </div>

      {searching && !fix && (
        <FilmSearch
          startWith={film.title}
          onPick={(picked) => {
            onFix(picked);
            setSearching(false);
          }}
          onCancel={() => setSearching(false)}
        />
      )}
    </li>
  );
}

function nameOf(film: MatchedFilm): string {
  return film.year === undefined ? film.title : `${film.title} (${film.year})`;
}

type FilmSearchProps = {
  /** The title from the export, as a first guess at what to search for. */
  startWith: string;
  onPick: (film: MatchedFilm) => void;
  onCancel: () => void;
};

/** A small search of TMDB. The person picks the film theirs really is. */
function FilmSearch({ startWith, onPick, onCancel }: FilmSearchProps) {
  const [query, setQuery] = useState(startWith.slice(0, SEARCH_MAX_CHARS));
  const [waiting, setWaiting] = useState(false);
  const [films, setFilms] = useState<MatchedFilm[] | null>(null);
  const [message, setMessage] = useState("");
  const fieldId = useId();

  async function search(event: FormEvent) {
    event.preventDefault();
    if (query.trim() === "" || waiting) return;
    setWaiting(true);
    setMessage("");
    try {
      const result = await searchFilmsToFix(query);
      if (result.ok) {
        setFilms(result.films);
        if (result.films.length === 0) setMessage("Nothing found. Check the spelling, or try the title in its own language.");
      } else {
        setFilms(null);
        setMessage(result.message);
      }
    } catch {
      setFilms(null);
      setMessage("The search did not go through. Try again.");
    }
    setWaiting(false);
  }

  return (
    <div className="mt-2 max-w-[560px]">
      <form onSubmit={search} className="flex flex-wrap items-end gap-2">
        <label htmlFor={fieldId} className="sr-only">
          Film title
        </label>
        <TextInput
          id={fieldId}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          maxLength={SEARCH_MAX_CHARS}
          autoComplete="off"
          className="min-w-0 flex-1 basis-56"
        />
        <Button type="submit" variant="quiet" disabled={waiting || query.trim() === ""} aria-busy={waiting}>
          Search
        </Button>
        <button type="button" className={textButton} onClick={onCancel}>
          Cancel
        </button>
      </form>

      <p role="status" className="mt-2 text-sm text-soft empty:hidden">
        {message}
      </p>

      {films && films.length > 0 && (
        <ul className="mt-2">
          {films.map((film) => (
            <li key={film.tmdbId}>
              <button
                type="button"
                onClick={() => onPick(film)}
                className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-button px-2 py-1.5 text-left transition-colors duration-150 ease-out hover:bg-raised"
              >
                <span className="w-8 flex-none">
                  <Poster title={film.title} src={film.poster} sizes="32px" decorative />
                </span>
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {film.title}
                  {film.year !== undefined && <span className="text-soft tabular-nums">, {film.year}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
