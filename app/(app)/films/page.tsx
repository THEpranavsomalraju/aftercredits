import type { Metadata, Route } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { buttonClass } from "@/components/button";
import { EveryoneScore } from "@/components/everyone-score";
import { ClearFilters, FilmFilters } from "@/components/film-filters";
import { Lean } from "@/components/lean";
import { Poster } from "@/components/poster";
import { filmQuerySchema, filmsAddress, isFiltered } from "@/lib/films/query";
import { listFilms } from "@/lib/films/source";
import type { Film } from "@/lib/films/types";
import { formatCount } from "@/lib/format";

export const metadata: Metadata = { title: "Films" };

const gridClass = "grid grid-cols-[repeat(auto-fill,minmax(136px,1fr))] gap-x-3.5 gap-y-[22px]";

// The Films page: every film as a wall of posters, with search, sort, and a few quiet filters.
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
  const { films, total, choices } = await listFilms(query);
  const filtered = isFiltered(query);

  // No films at all, before any search. This is what the live site shows until the catalog is loaded.
  if (total === 0 && !filtered) {
    return (
      <p className="mt-4 max-w-[46ch] text-soft">No films here yet. The catalog is still being loaded.</p>
    );
  }

  return (
    <FilmFilters query={query} choices={choices}>
      <div className="mb-4 flex items-baseline justify-between gap-4">
        {/* Read out when the results change, for people who cannot see the grid update. */}
        <p role="status" className="text-sm text-soft tabular-nums">
          {countLine(total, filtered)}
        </p>
        {/* When nothing matches, the one below is the only way out, so this one steps aside. */}
        {filtered && total > 0 && <ClearFilters look="text" />}
      </div>

      {total === 0 ? (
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

      {films.length < total && (
        <div className="mt-10 flex flex-col items-center gap-3">
          <p className="text-sm text-soft tabular-nums">
            Showing {formatCount(films.length)} of {formatCount(total)}
          </p>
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
    </FilmFilters>
  );
}

function countLine(total: number, filtered: boolean): string {
  if (total === 0) return "No films match";
  const films = total === 1 ? "1 film" : `${formatCount(total)} films`;
  return filtered ? `${films} ${total === 1 ? "matches" : "match"}` : films;
}

function FilmCard({ film }: { film: Film }) {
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
      {/* The Your taste score will sit at the start of this line, before the Everyone score. */}
      <p className="mt-2 text-right text-sm leading-snug">
        <EveryoneScore film={film} />
      </p>
    </li>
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
