import type { Metadata, Route } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AddToListCorner } from "@/components/add-to-list";
import { Lean } from "@/components/lean";
import { PersonPhoto } from "@/components/person-photo";
import { Poster } from "@/components/poster";
import { WantToWatchCorner } from "@/components/want-to-watch-button";
import { CREW_ROLE_NAMES, crewAddress, crewIdSchema, crewJobSchema, crewRoleLine } from "@/lib/films/crew";
import { getCrewPage, type CrewFilm, type CrewUpcomingFilm } from "@/lib/films/person";
import { formatCount } from "@/lib/format";
import { formatReleaseDate, idWithoutPage, type FilmToSave } from "@/lib/saved/model";

export async function generateMetadata({ params }: PageProps<"/crew/[id]">): Promise<Metadata> {
  const id = crewIdSchema.safeParse((await params).id);
  const page = id.success ? await getCrewPage(id.data, undefined) : null;
  return { title: page ? page.name : "Person not found" };
}

const pageClass = "mx-auto w-full max-w-[1120px] px-4 pt-7 pb-16";
// The photo beside the name. The loading boxes use the same two, so nothing moves when the person arrives.
const headClass = "flex items-center gap-4 sm:gap-6";
const photoClass = "w-[88px] flex-none sm:w-[120px]";
// The same wall of posters as the Films page.
const gridClass = "grid grid-cols-[repeat(auto-fill,minmax(136px,1fr))] gap-x-3.5 gap-y-[22px]";

// The person's screen: one person who makes films or acts in them, with their photo and their films in one job.
export default function CrewPage({ params, searchParams }: PageProps<"/crew/[id]">) {
  return (
    // Which person and role this is depends on the address, which is only known per request.
    <Suspense fallback={<CrewLoading />}>
      <CrewDetail params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function CrewDetail({ params, searchParams }: PageProps<"/crew/[id]">) {
  const id = crewIdSchema.safeParse((await params).id);
  if (!id.success) notFound();

  // A missing or made-up job is not an error. The person's busiest role is shown.
  const job = crewJobSchema.parse((await searchParams).job);
  const page = await getCrewPage(id.data, job);
  if (!page) notFound();

  return (
    <main className={pageClass}>
      <div className={headClass}>
        <div className={photoClass}>
          <PersonPhoto name={page.name} photoPath={page.photoPath} sizes="(min-width: 640px) 120px, 88px" nameBeside eager />
        </div>
        <div className="min-w-0">
          <h1 className="text-[clamp(28px,7vw,36px)] leading-tight font-bold tracking-tight text-balance">{page.name}</h1>
          <p className="mt-1.5 text-soft tabular-nums">
            {crewRoleLine(page.role, page.total)}
            {/* The films a person acted in are sorted by how well known they are, and every other job's by date. */}
            {page.films.length < page.total &&
              `, the ${page.role === "acting" ? "best known" : "newest"} ${formatCount(page.films.length)} shown`}
          </p>
        </div>
      </div>

      {page.roles.length > 1 && (
        <nav aria-label={`${page.name}’s roles`} className="mt-4">
          <ul className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
            {page.roles.map((role) => (
              <li key={role}>
                {role === page.role ? (
                  <span aria-current="page" className="font-semibold">
                    {CREW_ROLE_NAMES[role]}
                  </span>
                ) : (
                  <Link href={crewAddress(page.personId, role) as Route} className="flex min-h-11 items-center rounded-xs text-soft hover:underline sm:min-h-0">
                    {CREW_ROLE_NAMES[role]}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </nav>
      )}

      {/* The films still to come go first and get a heading. Most people have none, and then the wall needs no headings. */}
      {page.upcoming.length > 0 && (
        <section aria-labelledby="crew-coming-up" className="mt-7">
          <h2 id="crew-coming-up" className="text-xl leading-tight font-semibold">
            Coming up
          </h2>
          <ul className={`${gridClass} mt-3.5`}>
            {page.upcoming.map((film) => (
              <UpcomingFilmCard key={film.tmdbId} film={film} />
            ))}
          </ul>
        </section>
      )}
      {page.upcoming.length > 0 && <h2 className="mt-10 text-xl leading-tight font-semibold">Released</h2>}

      <ul className={`${gridClass} ${page.upcoming.length > 0 ? "mt-3.5" : "mt-7"}`}>
        {page.films.map((film) => (
          <CrewFilmCard key={film.tmdbId} film={film} />
        ))}
      </ul>

      {/* TMDB's terms ask for their logo next to this notice. */}
      <p className="mt-14 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-soft">
        <Image src="/tmdb.svg" alt="TMDB" width={77} height={10} className="shrink-0" />
        <span>
          Film details and images come from TMDB. This product uses the TMDB API but is not endorsed or certified by
          TMDB.
        </span>
      </p>
    </main>
  );
}

/** What "Want to watch" and a list keep for a film on this screen, whether or not we have a page for it. */
function toSave(film: CrewFilm | CrewUpcomingFilm): FilmToSave {
  const filmId = "filmId" in film ? film.filmId : undefined;
  return {
    filmId: filmId ?? idWithoutPage(film.tmdbId),
    inCatalogue: filmId !== undefined,
    title: film.title,
    year: "year" in film ? film.year : undefined,
    releaseDate: "releaseDate" in film ? film.releaseDate : undefined,
    poster: film.poster,
    tmdbId: film.tmdbId,
  };
}

/** One film on the wall. A film we have opens its page. Any other film is dimmed and goes nowhere. Both can be saved, and put in a list. */
function CrewFilmCard({ film }: { film: CrewFilm }) {
  const caption = (
    <>
      <span className="block [overflow-wrap:anywhere]">{film.title}</span>
      <span className="block text-soft tabular-nums">{film.year}</span>
    </>
  );

  if (!film.filmId) {
    return (
      <li className="text-soft">
        <div className="poster-spot relative">
          <div className="opacity-55">
            {/* The caption under it already names the film. */}
            <Poster title={film.title} year={film.year} src={film.poster} sizes="(min-width: 640px) 180px, 45vw" decorative />
          </div>
          <WantToWatchCorner film={toSave(film)} />
          <AddToListCorner film={toSave(film)} />
        </div>
        <p className="mt-2 text-sm leading-snug">{caption}</p>
      </li>
    );
  }

  return (
    <li>
      <div className="poster-spot relative">
        <Lean>
          <Poster
            title={film.title}
            year={film.year}
            src={film.poster}
            href={`/films/${film.filmId}` as Route}
            sizes="(min-width: 640px) 180px, 45vw"
          />
        </Lean>
        <WantToWatchCorner film={toSave(film)} />
        <AddToListCorner film={toSave(film)} />
      </div>
      <p className="mt-2 text-sm leading-snug">{caption}</p>
    </li>
  );
}

/** One film that is not out yet. We have no page for it, so like the other films without one it is dimmed. */
function UpcomingFilmCard({ film }: { film: CrewUpcomingFilm }) {
  return (
    <li className="text-soft">
      <div className="poster-spot relative">
        <div className="opacity-55">
          {/* The caption under it already names the film. */}
          <Poster title={film.title} src={film.poster} sizes="(min-width: 640px) 180px, 45vw" decorative />
        </div>
        <WantToWatchCorner film={toSave(film)} />
        <AddToListCorner film={toSave(film)} />
      </div>
      <p className="mt-2 text-sm leading-snug">
        <span className="block [overflow-wrap:anywhere]">{film.title}</span>
        <span className="block tabular-nums">
          {film.releaseDate ? formatReleaseDate(film.releaseDate) : "Date to be announced"}
        </span>
      </p>
    </li>
  );
}

/** Gray boxes in the same places as the real page, so nothing jumps when it arrives. */
function CrewLoading() {
  return (
    <main aria-busy="true" aria-label="Loading the person" className={pageClass}>
      <div className={headClass}>
        <div className={`${photoClass} aspect-[2/3] rounded-poster bg-raised`} />
        <div className="min-w-0 flex-1">
          <div className="h-[45px] w-72 max-w-[70%] rounded-button bg-raised" />
          <div className="mt-1.5 h-6 w-56 max-w-[55%] rounded-button bg-raised" />
        </div>
      </div>
      <div className={`${gridClass} mt-7`}>
        {Array.from({ length: 12 }, (_, box) => (
          <div key={box}>
            <div className="aspect-[2/3] rounded-poster bg-raised" />
            <div className="mt-2 h-10" />
          </div>
        ))}
      </div>
    </main>
  );
}
