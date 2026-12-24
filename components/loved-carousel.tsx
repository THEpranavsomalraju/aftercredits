"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import type { Route } from "next";
import { Avatar } from "@/components/avatar";
import { buttonClass } from "@/components/button";
import { EveryoneScore } from "@/components/everyone-score";
import { LensCarousel } from "@/components/lens-carousel";
import type { LensSlide } from "@/components/lens-stage";
import type { Person } from "@/lib/films/types";
import { lovedByLine, type LovedFilm } from "@/lib/home/feed";

type LovedCarouselProps = {
  heading: string;
  items: LovedFilm[];
  people: Person[];
};

/**
 * The carousel at the top of the home page.
 *
 * LensCarousel draws the posters, the arrows and the page's color. This part
 * adds the words about whichever film is in the middle.
 */
export function LovedCarousel({ heading, items, people }: LovedCarouselProps) {
  const router = useRouter();

  // Kept the same between renders, so the stage is not rebuilt each time the middle film changes.
  const slides = useMemo<LensSlide[]>(
    () => items.map(({ film }) => ({ id: film.id, title: film.title, color: film.accent, image: film.poster })),
    [items],
  );

  const colorOf = (name: string) => people.find((person) => person.name === name)?.color;

  return (
    <div className="pt-4">
      <LensCarousel
        label={heading}
        heading={
          <h1 className="text-center text-[clamp(24px,3.4vw,32px)] leading-tight font-bold tracking-tight text-balance">{heading}</h1>
        }
        slides={slides}
        onOpen={(index) => router.push(`/films/${items[index].film.id}` as Route)}
      >
        {(current) => {
          const { film, lovedBy } = items[current];
          return (
            <div className="min-h-[196px]">
              <h2 className="text-[clamp(26px,4vw,36px)] leading-[1.1] font-bold tracking-tight text-balance">{film.title}</h2>
              <p className="mt-2.5 mb-4 flex items-center justify-center gap-2.5">
                <span className="flex">
                  {lovedBy.slice(0, 3).map((name) => (
                    <span key={name} className="-ml-3 rounded-full ring-2 ring-bg first:ml-0">
                      <Avatar name={name} color={colorOf(name)} size="small" />
                    </span>
                  ))}
                </span>
                <span>{lovedByLine(lovedBy)}</span>
              </p>
              <p className="mb-4 text-sm">
                <EveryoneScore film={film} withCount />
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <Link href={`/films/${film.id}` as Route} className={buttonClass("accent")}>
                  Read reviews
                </Link>
                <span className="text-sm text-soft tabular-nums">
                  {current + 1}&nbsp;of&nbsp;{items.length}
                </span>
              </div>
            </div>
          );
        }}
      </LensCarousel>
    </div>
  );
}
