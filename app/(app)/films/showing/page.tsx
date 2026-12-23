import type { Metadata, Route } from "next";
import Image from "next/image";
import { Suspense } from "react";
import { FilmCard } from "@/components/film-card";
import { TryAgain } from "@/components/film-filters";
import { getEverythingShowing, thisMoment } from "@/lib/films/layers";

export const metadata: Metadata = { title: "In cinemas" };

const gridClass = "grid grid-cols-[repeat(auto-fill,minmax(136px,1fr))] gap-x-3.5 gap-y-[22px]";

// Everything showing in cinemas today, which the "In cinemas" row on the Films page shows the start of.
// It is TMDB's own list for one country (see FILMS_IN_CINEMAS_REGION in lib/config.ts), best known first.
export default function ShowingPage() {
  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 pt-7 pb-16">
      <h1 className="text-4xl leading-tight font-bold tracking-tight">In cinemas</h1>
      {/* What is showing depends on the day, which is only known per request. */}
      <Suspense fallback={<ShowingLoading />}>
        <Showing />
      </Suspense>
    </main>
  );
}

async function Showing() {
  const showing = await getEverythingShowing(await thisMoment());

  if (!showing.ok || showing.films.length === 0) {
    return (
      <div className="mt-6">
        <p role="status" className="text-soft">
          Films didn&rsquo;t load.
        </p>
        <div className="mt-3">
          <TryAgain />
        </div>
      </div>
    );
  }

  return (
    <>
      <ul className={`${gridClass} mt-6`}>
        {showing.films.map((film) => (
          <FilmCard key={film.id} film={{ ...film, href: `/films/${film.id}` as Route }} grows />
        ))}
      </ul>
      {/* TMDB's terms ask for their logo next to this notice. */}
      <p className="mt-14 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-soft">
        <Image src="/tmdb.svg" alt="TMDB" width={77} height={10} className="shrink-0" />
        <span>Film details and images come from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.</span>
      </p>
    </>
  );
}

/** Gray boxes in the same places as the films, so nothing jumps when they arrive. */
function ShowingLoading() {
  return (
    <div aria-busy="true" aria-label="Loading films" className={`${gridClass} mt-6`}>
      {Array.from({ length: 14 }, (_, box) => (
        <div key={box}>
          <div className="aspect-[2/3] rounded-poster bg-raised" />
          <div className="mt-2 h-5" />
        </div>
      ))}
    </div>
  );
}
