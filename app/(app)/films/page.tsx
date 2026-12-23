import type { Metadata, Route } from "next";
import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { buttonClass } from "@/components/button";
import { FilmCard } from "@/components/film-card";
import { ClearFilters, FilmFilters, TryAgain } from "@/components/film-filters";
import { ProgrammeLayers, WantToWatchLayer } from "@/components/film-layers";
import { whoIsAsking } from "@/lib/auth/session";
import { FILMS_PAGE_SIZE } from "@/lib/config";
import { databaseConfigured } from "@/lib/db";
import { getFilmLayers, thisMoment } from "@/lib/films/layers";
import { filmQuerySchema, filmsAddress, isFiltered, showsLayers } from "@/lib/films/query";
import { findFilms, getFilmChoices } from "@/lib/films/search";
import { formatCount } from "@/lib/format";
import { listSavedFilms } from "@/lib/saved/database";
import type { SavedFilm } from "@/lib/saved/model";

export const metadata: Metadata = { title: "Films" };

const gridClass = "grid grid-cols-[repeat(auto-fill,minmax(136px,1fr))] gap-x-3.5 gap-y-[22px]";

// The Films page. Before anything is typed or chosen it is a programme in layers: what the person saved, what is
// in cinemas, the director and the double bill of the day, a year and a place, and under them every film there is
// as a wall of posters. A search, a filter or a sort swaps the layers for the films that fit, at the same address.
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
  // The layers are for the page as it opens. "Show more" keeps them, so the wall grows without the page jumping.
  const layered = showsLayers(query);
  const [found, choices, layers, saved] = await Promise.all([
    findFilms(query, FILMS_PAGE_SIZE),
    getFilmChoices(),
    // The programme goes by the day in UTC, the same for everyone.
    layered ? thisMoment().then(getFilmLayers) : null,
    layered ? savedByWhoeverAsks() : [],
  ]);

  // What the person saved is in our database, so it is shown whether or not TMDB answers.
  const wantToWatch = layered && saved.length > 0 && <WantToWatchLayer films={saved} />;

  // Without the filters there is no page to draw, so the line stands alone under what the person saved.
  if (!choices) {
    return (
      <>
        {wantToWatch}
        <FilmsDidNotLoad />
      </>
    );
  }

  if (!found.ok) {
    return (
      <FilmFilters query={query} choices={choices}>
        {wantToWatch}
        <FilmsDidNotLoad />
      </FilmFilters>
    );
  }

  const { films, total, more } = found;
  const filtered = isFiltered(query);

  return (
    <FilmFilters query={query} choices={choices}>
      {layered && (
        // The first layer sits a little closer to the search than the layers sit to each other.
        <div className="-mt-1.5">
          {wantToWatch}
          {layers && <ProgrammeLayers layers={layers} />}
        </div>
      )}

      {/* The line keeps its height when it has nothing to say, so the grid never moves. */}
      <div className={`flex min-h-5 items-baseline justify-between gap-4 ${layered ? "mt-[34px] mb-3.5 sm:mt-11" : "mb-4"}`}>
        {layered && (
          <h2 id="every-film" className="text-xl leading-[1.3] font-semibold tracking-[-0.01em]">
            Every film
          </h2>
        )}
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
            <FilmCard key={film.id} film={{ ...film, href: `/films/${film.id}` as Route }} grows />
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

/**
 * What the signed-in person saved under "Want to watch", newest first. Nothing for a visitor, on a copy of the
 * site with no database, and when the database cannot be reached: the layer is then left out.
 *
 * The id is the one the sign-in gave, never one from the address, so nobody is shown another person's films.
 */
async function savedByWhoeverAsks(): Promise<SavedFilm[]> {
  if (!databaseConfigured()) return [];
  // Next.js can draw a page before anybody opens it. It never goes past this line then, so who is asking is
  // only ever asked for a person who opened the page.
  await connection();
  try {
    const { id } = await whoIsAsking();
    return id === null ? [] : await listSavedFilms(id);
  } catch (error) {
    console.warn("Could not load Want to watch for the Films page.", error);
    return [];
  }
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
