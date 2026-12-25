"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { LensCarousel } from "@/components/lens-carousel";
import type { LensSlide } from "@/components/lens-stage";
import type { HomeCarousel as Carousel } from "@/lib/home/personal-source";
import { loggedByLine } from "@/lib/home/reasons";
import { carouselWordsClass } from "./home-carousel-room";

/**
 * The carousel on a person's own home page (#345), the same for everyone: the films most watched on the site
 * this week, or the day's films of the list kept by hand. Under the film in the middle are its title, its
 * director and its year, and how many people logged it when that is what the carousel is of. That count is of
 * people, never of ratings, and it is gray like every number that is everyone's. No score is shown.
 */
export function HomeCarousel({ carousel: { heading, films } }: { carousel: Carousel }) {
  const router = useRouter();

  // Kept the same between renders, so the stage is not rebuilt each time the middle film changes.
  const slides = useMemo<LensSlide[]>(() => films.map((film) => ({ id: film.id, title: film.title, color: film.accent, image: film.poster })), [films]);

  return (
    <div className="pt-5">
      <LensCarousel
        label={heading}
        heading={
          <div className="mx-auto w-full max-w-[1120px] px-4">
            <h2 className="text-xl leading-[1.3] font-semibold tracking-[-0.01em]">{heading}</h2>
          </div>
        }
        slides={slides}
        onOpen={(index) => router.push(`/films/${films[index].id}` as Route)}
      >
        {(current) => {
          const film = films[current];
          return (
            // Tall enough for a title of two lines and the count, so the page under it does not move from film to film.
            <div className={carouselWordsClass}>
              <h3 className="text-[22px] leading-tight font-semibold tracking-[-0.01em] text-balance">{film.title}</h3>
              <p className="mt-0.5 text-[15px] text-soft tabular-nums">{[film.director, film.year].filter(Boolean).join(", ")}</p>
              {film.people !== undefined && <p className="mt-0.5 text-sm text-everyone tabular-nums">{loggedByLine(film.people)}</p>}
            </div>
          );
        }}
      </LensCarousel>
    </div>
  );
}
