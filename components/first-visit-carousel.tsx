"use client";

import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { LensCarousel } from "@/components/lens-carousel";
import type { LensSlide } from "@/components/lens-stage";
import { joinAddress } from "@/lib/auth/paths";
import type { ListedFilm } from "@/lib/films/types";

/**
 * The carousel on the home page a visitor who is not signed in gets (#261): films, and under the one in the
 * middle its title, its director and its year. No person and no score. A film's own page needs an account, so
 * the poster in the middle leads to sign-in, which comes back to that film. It has a heading only when one is given.
 */
export function FirstVisitCarousel({ heading, films }: { heading?: string; films: ListedFilm[] }) {
  const router = useRouter();

  // Kept the same between renders, so the stage is not rebuilt each time the middle film changes.
  const slides = useMemo<LensSlide[]>(
    () => films.map((film) => ({ id: film.id, title: film.title, color: film.accent, image: film.poster })),
    [films],
  );

  return (
    <LensCarousel
      label={heading ?? "Films"}
      heading={heading && <h2 className="text-center text-xl leading-tight font-semibold">{heading}</h2>}
      slides={slides}
      onOpen={(index) => router.push(joinAddress(`/films/${films[index].id}`))}
    >
      {(current) => {
        const film = films[current];
        return (
          // Tall enough for a title of two lines, so the page under it does not move from film to film.
          <div className="min-h-[112px] sm:min-h-[120px]">
            <h3 className="text-[clamp(26px,4vw,36px)] leading-[1.1] font-bold tracking-tight text-balance">{film.title}</h3>
            <p className="mt-2 text-soft tabular-nums">{[film.director, film.year].filter(Boolean).join(", ")}</p>
            <p className="mt-1 text-sm text-soft tabular-nums">
              {current + 1}&nbsp;of&nbsp;{films.length}
            </p>
          </div>
        );
      }}
    </LensCarousel>
  );
}
