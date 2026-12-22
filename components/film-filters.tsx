"use client";

import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition, type ReactNode } from "react";
import { Select, TextInput } from "@/components/field";
import { SEARCH_MAX_CHARS } from "@/lib/config";
import { filmQuerySchema, filmsAddress, SORTS, type FilmQuery } from "@/lib/films/query";

// How long to wait after the last keystroke before searching, in milliseconds.
const TYPING_PAUSE = 250;

type FilmFiltersProps = {
  /** What the page is showing now, read from its address. */
  query: FilmQuery;
  genres: string[];
  /** The results. They dim while the next results load. */
  children: ReactNode;
};

/**
 * The search box, sort, and genre choices on the Films page.
 * Every change goes into the address, so a search can be shared or reloaded.
 * Without JavaScript it is a plain form: type, press Enter, and it still works.
 */
export function FilmFilters({ query, genres, children }: FilmFiltersProps) {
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

  return (
    <>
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
          {genres.map((genre) => (
            <option key={genre}>{genre}</option>
          ))}
        </Select>
      </form>

      <div aria-busy={loading} className={`transition-opacity duration-150 ease-out ${loading ? "opacity-50" : ""}`}>
        {children}
      </div>
    </>
  );
}
