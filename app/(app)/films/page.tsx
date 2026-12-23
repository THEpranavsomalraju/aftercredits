import type { Metadata, Route } from "next";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { buttonClass } from "@/components/button";
import { ClearFilters, FilmFilters, TryAgain } from "@/components/film-filters";
import { Lean } from "@/components/lean";
import { Poster } from "@/components/poster";
import { FILMS_PAGE_SIZE } from "@/lib/config";
import { filmQuerySchema, filmsAddress, isFiltered } from "@/lib/films/query";
import { findFilms, getFilmChoices } from "@/lib/films/search";
import type { ListedFilm } from "@/lib/films/types";
import { formatCount } from "@/lib/format";

export const metadata: Metadata = { title: "Films" };

const gridClass = "grid grid-cols-[repeat(auto-fill,minmax(136px,1fr))] gap-x-3.5 gap-y-[22px]";

// The Films page: every film there is as a wall of posters, with search, sort, and a few quiet filters.
export default function FilmsPage({ searchParams }: PageProps<"/films">) {
  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 pt-7 pb-16">
      <h1 className="text-4xl leading-tight font-bold tracking-tight">Films</h1>
      {/* What to show depends on the address, which is only known per request. */}
      <Suspense fallback={<FilmsLoading />}>
        <FilmsBrowser searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function FilmsBrowser({ searchParams }: Pick<PageProps<"/films">, "searchParams">) {
  const query = filmQuerySchema.parse(await searchParams);
  const [found, choices] = await Promise.all([findFilms(query, FILMS_PAGE_SIZE), getFilmChoices()]);

  // Without the filters there is no page to draw, so the line stands alone.
  if (!choices) return <FilmsDidNotLoad />;

  if (!found.ok) {
    return (
      <FilmFilters query={query} choices={choices}>
        <FilmsDidNotLoad />
      </FilmFilters>
    );
  }

  const { films, total, more } = found;
  const filtered = isFiltered(query);

  return (
    <FilmFilters query={query} choices={choices}>
      {/* The line keeps its height when it has nothing to say, so the grid never moves. */}
      <div className="mb-4 flex min-h-5 items-baseline justify-between gap-4">
        {/* Read out when the results change, for people who cannot see the grid update. */}
        <p role="status" className="text-sm text-soft tabular-nums">
          {films.length === 0 ? "No films match" : total === null ? <span className="sr-only">{shownLine(films.length)}</span> : countLine(total, filtered)}
        </p>
        {/* When nothing matches, the one below is the only way out, so this one steps aside. */}
        {filtered && films.length > 0 && <ClearFilters look="text" />}
      </div>

      {films.length === 0 ? (
        <div>
          <p className="text-soft">Try a shorter search or fewer filters.</p>
          <div className="mt-3">
            <ClearFilters look="button" />
          </div>
        </div>
      ) : (
        <ul className={gridClass}>
          {films.map((film) => (
            <FilmCard key={film.id} film={film} />
          ))}
        </ul>
      )}

      {more && (
        <div className="mt-10 flex flex-col items-center gap-3">
          {total !== null && (
            <p className="text-sm text-soft tabular-nums">
              {formatCount(films.length)} of {formatCount(total)}
            </p>
          )}
          <Link
            href={filmsAddress({ ...query, page: query.page + 1 }) as Route}
            replace
            scroll={false}
            className={buttonClass("quiet")}
          >
            Show more
          </Link>
        </div>
      )}

      {found.fromTmdb && <TmdbNotice />}
    </FilmFilters>
  );
}

function countLine(total: number, filtered: boolean): string {
  const films = total === 1 ? "1 film" : `${formatCount(total)} films`;
  return filtered ? `${films} ${total === 1 ? "matches" : "match"}` : films;
}

/** For a screen reader, when how many films match in all is not known. */
function shownLine(shown: number): string {
  return shown === 1 ? "1 film shown" : `${formatCount(shown)} films shown`;
}

function FilmCard({ film }: { film: ListedFilm }) {
  return (
    <li>
      <Lean>
        <Poster
          title={film.title}
          year={film.year}
          src={film.poster}
          color={film.accent}
          href={`/films/${film.id}` as Route}
          sizes="(min-width: 640px) 180px, 45vw"
          transitionName={`poster-${film.id}`}
        />
      </Lean>
      {/* The poster's link already says both, so a screen reader is not told twice. */}
      <p aria-hidden="true" className="mt-2 flex items-baseline gap-2 text-sm leading-snug">
        <span className="truncate">{film.title}</span>
        <span className="ml-auto shrink-0 text-soft tabular-nums">{film.year}</span>
      </p>
    </li>
  );
}

/** TMDB cannot be asked. Nothing stands in for its films. */
function FilmsDidNotLoad() {
  return (
    <div className="mt-4">
      <p role="status" className="text-soft">
        Films didn&rsquo;t load.
      </p>
      <div className="mt-3">
        <TryAgain />
      </div>
    </div>
  );
}

/** TMDB's terms ask for their logo next to this notice. */
function TmdbNotice() {
  return (
    <p className="mt-14 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-soft">
      <Image src="/tmdb.svg" alt="TMDB" width={77} height={10} className="shrink-0" />
      <span>Film details and images come from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.</span>
    </p>
  );
}

/** Gray boxes in the same places as the real page, so nothing jumps when it arrives. */
function FilmsLoading() {
  return (
    <div aria-busy="true" aria-label="Loading films">
      <div className="mt-5 mb-6 flex flex-wrap gap-3">
        <div className="h-11 flex-[2_1_220px] rounded-button bg-raised" />
        {Array.from({ length: 5 }, (_, box) => (
          <div key={box} className="h-11 flex-[1_1_150px] rounded-button bg-raised" />
        ))}
      </div>
      <div className="mb-4 h-5" />
      <div className={gridClass}>
        {Array.from({ length: 12 }, (_, box) => (
          <div key={box}>
            <div className="aspect-[2/3] rounded-poster bg-raised" />
            <div className="mt-2 h-5" />
          </div>
        ))}
      </div>
    </div>
  );
}
