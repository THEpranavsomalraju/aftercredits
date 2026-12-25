"use client";

import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { Button, buttonClass } from "@/components/button";
import { Select, TextInput } from "@/components/field";
import { SEARCH_MAX_CHARS, SEARCH_TYPING_PAUSE_MS } from "@/lib/config";
import { filmQuerySchema, filmsAddress, RUNTIME_RANGES, SORTS, type FilmQuery } from "@/lib/films/query";
import type { FilmChoices } from "@/lib/films/search";

type FilmFiltersProps = {
  /** What the page is showing now, read from its address. */
  query: FilmQuery;
  /** What each filter can offer. A filter with nothing to offer is left out. */
  choices: FilmChoices;
  /** The results. They dim while the next results load. */
  children: ReactNode;
};

// The fields that narrow the films. "Clear filters" empties these and leaves the sort alone.
const FILTER_FIELDS = ["q", "genre", "country", "language", "runtime"] as const;
// The filters that fold behind the "Filters" button on a phone, with the sort.
const FOLDED_FIELDS = ["genre", "country", "language", "runtime"] as const;

const FOLD_ID = "film-filters";

type ClearFiltersAction = {
  /** The page with no filters, in the same order as now. */
  address: string;
  /** Empties the filter fields, which would otherwise keep showing the old choices. */
  emptyFields: () => void;
};

const ClearFiltersContext = createContext<ClearFiltersAction | null>(null);

/**
 * The search box, sort, and filter choices on the Films page.
 * Every change goes into the address, so a search can be shared or reloaded.
 * TMDB's search takes no sort and no filter, so those fields wait, dimmed, while there is a search.
 * Without JavaScript it is a plain form: type, press Enter, and it still works.
 */
export function FilmFilters({ query, choices, children }: FilmFiltersProps) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [loading, startLoading] = useTransition();
  // A search of every film cannot be narrowed or sorted, so the other fields wait while there is one.
  const [searching, setSearching] = useState(query.q !== "");
  const waiting = searching && !choices.narrowsSearch;
  // On a phone the sort and the filters fold behind one button, so the films start on the first screen.
  // They open already when one of them is in use, so a choice is never out of sight.
  const [open, setOpen] = useState(query.sort !== "popular" || FOLDED_FIELDS.some((name) => query[name] !== ""));
  const folded = open ? "" : "max-sm:hidden";

  useEffect(() => () => clearTimeout(typingTimer.current), []);

  function showResults() {
    clearTimeout(typingTimer.current);
    if (!form.current) return;
    // The form has no page field, so every new search starts from the first page.
    const next = filmQuerySchema.parse(Object.fromEntries(new FormData(form.current)));
    startLoading(() => router.replace(filmsAddress(next) as Route, { scroll: false }));
  }

  function showResultsAfterTyping(typed: string) {
    setSearching(typed.trim() !== "");
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(showResults, SEARCH_TYPING_PAUSE_MS);
  }

  function emptyFields() {
    setSearching(false);
    clearTimeout(typingTimer.current);
    for (const name of FILTER_FIELDS) {
      const field = form.current?.elements.namedItem(name);
      if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement) field.value = "";
    }
  }

  const runtimes = RUNTIME_RANGES.filter((range) => choices.runtimes.includes(range.value));

  return (
    <ClearFiltersContext value={{ address: filmsAddress({ sort: query.sort }), emptyFields }}>
      <form
        ref={form}
        action="/films"
        role="search"
        className="mt-5 mb-6 flex flex-wrap gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          showResults();
        }}
      >
        <label className="relative block flex-[1_1_60%] sm:flex-[2_1_220px]">
          <span className="sr-only">Search films</span>
          <MagnifyingGlassIcon
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-[18px] -translate-y-1/2 text-soft"
          />
          <TextInput
            type="search"
            name="q"
            defaultValue={query.q}
            maxLength={SEARCH_MAX_CHARS}
            placeholder="Search title or director"
            autoComplete="off"
            className="pl-10"
            onChange={(event) => showResultsAfterTyping(event.target.value)}
          />
        </label>

        <button
          type="button"
          aria-expanded={open}
          aria-controls={FOLD_ID}
          onClick={() => setOpen(!open)}
          className="min-h-11 flex-none cursor-pointer rounded-button border border-line bg-raised px-3.5 text-base text-ink transition-colors duration-150 ease-out hover:border-soft/60 sm:hidden"
        >
          Filters
        </button>

        <div id={FOLD_ID} className={`contents ${folded}`}>
          <Select
            name="sort"
            disabled={waiting}
            aria-label="Sort by"
            defaultValue={query.sort}
            className="max-sm:flex-[1_1_40%] sm:flex-[1_1_150px]"
            onChange={showResults}
          >
            {SORTS.map((sort) => (
              <option key={sort.value} value={sort.value}>
                {sort.label}
              </option>
            ))}
          </Select>

          <Select
            name="genre"
            disabled={waiting}
            aria-label="Genre"
            defaultValue={query.genre}
            className="max-sm:flex-[1_1_40%] sm:flex-[1_1_150px]"
            onChange={showResults}
          >
            <option value="">All genres</option>
            {choices.genres.map((genre) => (
              <option key={genre.value} value={genre.value}>
                {genre.label}
              </option>
            ))}
          </Select>

          {choices.countries.length > 0 && (
            <Select
              name="country"
              disabled={waiting}
              aria-label="Country"
              defaultValue={query.country}
              // A little wider than the others, because country names run long.
              className="max-sm:flex-[1_1_40%] sm:flex-[1_1_175px]"
              onChange={showResults}
            >
              <option value="">All countries</option>
              {choices.countries.map((country) => (
                <option key={country.value} value={country.value}>
                  {country.label}
                </option>
              ))}
            </Select>
          )}

          {choices.languages.length > 0 && (
            <Select
              name="language"
              disabled={waiting}
              aria-label="Original language"
              defaultValue={query.language}
              className="max-sm:flex-[1_1_40%] sm:flex-[1_1_150px]"
              onChange={showResults}
            >
              <option value="">All languages</option>
              {choices.languages.map((language) => (
                <option key={language.value} value={language.value}>
                  {language.label}
                </option>
              ))}
            </Select>
          )}

          {runtimes.length > 0 && (
            <Select
              name="runtime"
              disabled={waiting}
              aria-label="Runtime"
              defaultValue={query.runtime}
              className="max-sm:flex-[1_1_40%] sm:flex-[1_1_150px]"
              onChange={showResults}
            >
              <option value="">Any runtime</option>
              {runtimes.map((range) => (
                <option key={range.value} value={range.value}>
                  {range.label}
                </option>
              ))}
            </Select>
          )}
        </div>
      </form>

      <div aria-busy={loading} className={`transition-opacity duration-150 ease-out ${loading ? "opacity-50" : ""}`}>
        {children}
      </div>
    </ClearFiltersContext>
  );
}

/**
 * A link back to every film, keeping the sort. It only works inside FilmFilters.
 * "text" is the quiet one beside the count, and "button" is the one shown when nothing matches.
 */
export function ClearFilters({ look }: { look: "text" | "button" }) {
  const action = useContext(ClearFiltersContext);
  if (!action) return null;

  return (
    <Link
      href={action.address as Route}
      replace
      scroll={false}
      onClick={action.emptyFields}
      className={
        look === "button"
          ? buttonClass("quiet")
          : "tap-room text-sm text-soft underline underline-offset-4 transition-colors duration-150 ease-out hover:text-ink"
      }
    >
      Clear filters
    </Link>
  );
}

/** Asks for the page again, after films did not load. */
export function TryAgain() {
  const router = useRouter();
  const [loading, startLoading] = useTransition();

  return (
    <Button variant="quiet" disabled={loading} onClick={() => startLoading(() => router.refresh())}>
      Try again
    </Button>
  );
}
