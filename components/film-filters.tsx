"use client";

import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useTransition, type ReactNode } from "react";
import { buttonClass } from "@/components/button";
import { Select, TextInput } from "@/components/field";
import { SEARCH_MAX_CHARS } from "@/lib/config";
import { filmQuerySchema, filmsAddress, RUNTIME_RANGES, SORTS, type FilmQuery } from "@/lib/films/query";
import type { FilmChoices } from "@/lib/films/source";

// How long to wait after the last keystroke before searching, in milliseconds.
const TYPING_PAUSE = 250;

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
 * Without JavaScript it is a plain form: type, press Enter, and it still works.
 */
export function FilmFilters({ query, choices, children }: FilmFiltersProps) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [loading, startLoading] = useTransition();

  useEffect(() => () => clearTimeout(typingTimer.current), []);

  function showResults() {
    clearTimeout(typingTimer.current);
    if (!form.current) return;
    // The form has no page field, so every new search starts from the first page.
    const next = filmQuerySchema.parse(Object.fromEntries(new FormData(form.current)));
    startLoading(() => router.replace(filmsAddress(next) as Route, { scroll: false }));
  }

  function showResultsAfterTyping() {
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(showResults, TYPING_PAUSE);
  }

  function emptyFields() {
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
        <label className="relative block flex-[2_1_220px]">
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
            onChange={showResultsAfterTyping}
          />
        </label>

        <Select
          name="sort"
          aria-label="Sort by"
          defaultValue={query.sort}
          className="flex-[1_1_150px]"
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
          aria-label="Genre"
          defaultValue={query.genre}
          className="flex-[1_1_150px]"
          onChange={showResults}
        >
          <option value="">All genres</option>
          {choices.genres.map((genre) => (
            <option key={genre}>{genre}</option>
          ))}
        </Select>

        {choices.countries.length > 0 && (
          <Select
            name="country"
            aria-label="Country"
            defaultValue={query.country}
            // A little wider than the others, because country names run long.
            className="flex-[1_1_175px]"
            onChange={showResults}
          >
            <option value="">All countries</option>
            {choices.countries.map((country) => (
              <option key={country}>{country}</option>
            ))}
          </Select>
        )}

        {choices.languages.length > 0 && (
          <Select
            name="language"
            aria-label="Original language"
            defaultValue={query.language}
            className="flex-[1_1_150px]"
            onChange={showResults}
          >
            <option value="">All languages</option>
            {choices.languages.map((language) => (
              <option key={language}>{language}</option>
            ))}
          </Select>
        )}

        {runtimes.length > 0 && (
          <Select
            name="runtime"
            aria-label="Runtime"
            defaultValue={query.runtime}
            className="flex-[1_1_150px]"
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
          : "text-sm text-soft underline underline-offset-4 transition-colors duration-150 ease-out hover:text-ink"
      }
    >
      Clear filters
    </Link>
  );
}
