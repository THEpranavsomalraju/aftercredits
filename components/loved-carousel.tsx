"use client";

import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Route } from "next";
import { Avatar } from "@/components/avatar";
import { buttonClass } from "@/components/button";
import { EveryoneScore } from "@/components/everyone-score";
import { PageTint } from "@/components/page-tint";
import { LensStage, type LensSlide, type LensStageHandle } from "@/components/lens-stage";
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
 * The posters are drawn by LensStage. This part adds the heading, the arrow
 * buttons and arrow keys, and the words about whichever film is in the middle.
 * The page takes that film's color.
 */
export function LovedCarousel({ heading, items, people }: LovedCarouselProps) {
  const router = useRouter();
  const stage = useRef<LensStageHandle>(null);
  const [current, setCurrent] = useState(0);

  // Kept the same between renders, so the stage is not rebuilt each time the middle film changes.
  const slides = useMemo<LensSlide[]>(
    () => items.map(({ film }) => ({ id: film.id, title: film.title, color: film.accent, image: film.poster })),
    [items],
  );

  // Left and right arrow keys move the carousel, unless the person is typing or in a dialog.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      const target = event.target as HTMLElement;
      if (!step || target.closest("input, textarea, select, dialog")) return;
      event.preventDefault();
      stage.current?.step(step);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const { film, lovedBy } = items[current];
  const colorOf = (name: string) => people.find((person) => person.name === name)?.color;
  const filmPage = `/films/${film.id}` as Route;

  return (
    <section aria-roledescription="carousel" aria-label={heading} className="pt-4">
      {/* The whole page takes the color of the centered film. */}
      <PageTint color={film.accent} />
      <h1 className="text-center text-[clamp(24px,3.4vw,32px)] leading-tight font-bold tracking-tight text-balance">
        {heading}
      </h1>

      <div className="relative mt-3">
        <LensStage
          ref={stage}
          slides={slides}
          onChange={setCurrent}
          onOpen={(index) => router.push(`/films/${items[index].film.id}` as Route)}
        />
        <ArrowButton direction="previous" onClick={() => stage.current?.step(-1)} />
        <ArrowButton direction="next" onClick={() => stage.current?.step(1)} />
      </div>

      {/* What is in the middle right now. Screen readers hear it change, because the live region itself stays while its content is replaced. */}
      <div aria-live="polite">
        <div key={film.id} className="settle min-h-[196px] px-4 text-center">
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
            <Link href={filmPage} className={buttonClass("accent")}>
              Read reviews
            </Link>
            <span className="text-sm text-soft tabular-nums">
              {current + 1}&nbsp;of&nbsp;{items.length}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

function ArrowButton({ direction, onClick }: { direction: "previous" | "next"; onClick: () => void }) {
  const next = direction === "next";
  return (
    <button
      type="button"
      aria-label={next ? "Next film" : "Previous film"}
      onClick={onClick}
      className={`absolute top-1/2 z-10 grid size-11 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-raised inset-ring inset-ring-ink/10 transition-[scale,background-color] duration-150 ease-out hover:bg-line active:scale-[0.97] max-sm:not-focus-visible:sr-only ${
        next ? "right-[3vw]" : "left-[3vw]"
      }`}
    >
      {next ? <CaretRightIcon size={20} aria-hidden="true" /> : <CaretLeftIcon size={20} aria-hidden="true" />}
    </button>
  );
}
