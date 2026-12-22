"use client";

import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Route } from "next";
import { Avatar } from "@/components/avatar";
import { buttonClass } from "@/components/button";
import { EveryoneScore } from "@/components/everyone-score";
import { PageTint } from "@/components/page-tint";
import { Poster } from "@/components/poster";
import type { Person } from "@/lib/films/types";
import { lovedByLine, type LovedFilm } from "@/lib/home/feed";

const GAP = 18; // pixels between posters, matching the gap-[18px] class below

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// How the side posters are posed, for each step away from the middle.
const TURN_DEGREES = 34; // how far a side poster turns toward the middle
const SET_BACK = 110; // how far back it sits, in pixels
const TUCK = 92; // how far it slides in behind its neighbor, in pixels

type LovedCarouselProps = {
  heading: string;
  items: LovedFilm[];
  people: Person[];
};

/**
 * The row of posters at the top of the home page.
 *
 * It is an ordinary sideways-scrolling row, so swiping and trackpads just work.
 * On top of that: the arrow buttons and arrow keys move one poster at a time,
 * posters lean back as they leave the middle, and the page takes the color of
 * whichever film is in the middle. It never moves on its own.
 */
export function LovedCarousel({ heading, items, people }: LovedCarouselProps) {
  const track = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(Math.min(2, items.length - 1));
  const currentRef = useRef(current);

  /** Scrolls so that poster number `index` sits in the middle. */
  const goTo = useCallback(
    (index: number, smooth = true) => {
      const row = track.current;
      const poster = row?.children[Math.max(0, Math.min(items.length - 1, index))] as HTMLElement | undefined;
      if (!row || !poster) return;
      row.scrollTo({
        left: poster.offsetLeft - (row.clientWidth - poster.offsetWidth) / 2,
        behavior: smooth && !prefersReducedMotion() ? "smooth" : "instant",
      });
    },
    [items.length],
  );

  // Leans each poster by how far it is from the middle, and notes which one is centered.
  const pose = useCallback(() => {
    const row = track.current;
    if (!row) return;
    const middle = row.scrollLeft + row.clientWidth / 2;
    const flat = prefersReducedMotion();
    let closest = 0;
    let closestDistance = Infinity;

    Array.from(row.children).forEach((child, index) => {
      const poster = child as HTMLElement;
      // Distance from the middle, measured in posters: 0 is centered, 1 is one poster to the right.
      const distance = (poster.offsetLeft + poster.offsetWidth / 2 - middle) / (poster.offsetWidth + GAP);
      if (Math.abs(distance) < closestDistance) {
        closestDistance = Math.abs(distance);
        closest = index;
      }
      if (flat) return;
      const lean = Math.max(-2.5, Math.min(2.5, distance));
      const away = Math.abs(lean);
      // Side posters turn toward the middle, sit further back, and tuck in behind their neighbor.
      // They all turn by the same angle once they are a full step away, like a fanned stack.
      const turn = Math.max(-1, Math.min(1, lean)) * -TURN_DEGREES;
      poster.style.transform = `perspective(900px) translateX(${-lean * TUCK}px) translateZ(${-away * SET_BACK}px) rotateY(${turn}deg)`;
      // Darkened, not faded, so each poster keeps a solid, crisp edge against the one behind it.
      poster.style.filter = `brightness(${1 - Math.min(0.62, away * 0.34)})`;
      poster.style.zIndex = String(10 - Math.round(away * 2));
    });

    if (closest !== currentRef.current) {
      currentRef.current = closest;
      setCurrent(closest);
    }
  }, []);

  // Start on the middle poster, then re-pose whenever the row scrolls or the window resizes.
  useEffect(() => {
    const row = track.current;
    if (!row) return;
    goTo(currentRef.current, false);
    pose();

    let frame = 0;
    const onScroll = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        pose();
      });
    };
    row.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      row.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [goTo, pose]);

  // Left and right arrow keys move the carousel, unless the person is typing or in a dialog.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      const target = event.target as HTMLElement;
      if (!step || target.closest("input, textarea, select, dialog")) return;
      event.preventDefault();
      goTo(currentRef.current + step);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [goTo]);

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

      <div className="relative">
        <div
          ref={track}
          className="flex snap-x snap-mandatory gap-[18px] overflow-x-auto px-[calc(50%-var(--poster)/2)] pt-[30px] pb-[34px] [--poster:clamp(176px,23vw,258px)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {items.map((item, index) => (
            <Link
              key={item.film.id}
              href={`/films/${item.film.id}` as Route}
              role="group"
              aria-roledescription="slide"
              aria-label={`${index + 1} of ${items.length}: ${item.film.title} (${item.film.year})`}
              aria-current={index === current ? "true" : undefined}
              // A poster off to the side comes to the middle first. The middle one opens the film.
              onClick={(event) => {
                if (index === current) return;
                event.preventDefault();
                goTo(index);
              }}
              className="relative w-(--poster) flex-none snap-center will-change-transform"
            >
              <Poster title={item.film.title} color={item.film.accent} decorative />
            </Link>
          ))}
        </div>

        <ArrowButton direction="previous" disabled={current === 0} onClick={() => goTo(current - 1)} />
        <ArrowButton direction="next" disabled={current === items.length - 1} onClick={() => goTo(current + 1)} />
      </div>

      {/* What is in the middle right now. Screen readers hear it change. */}
      <div key={film.id} aria-live="polite" className="settle min-h-[196px] px-4 text-center">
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
    </section>
  );
}

function ArrowButton({
  direction,
  disabled,
  onClick,
}: {
  direction: "previous" | "next";
  disabled: boolean;
  onClick: () => void;
}) {
  const next = direction === "next";
  return (
    <button
      type="button"
      aria-label={next ? "Next film" : "Previous film"}
      aria-disabled={disabled}
      onClick={() => !disabled && onClick()}
      // aria-disabled keeps keyboard focus on the button at either end of the row.
      className={`absolute top-1/2 z-10 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-raised inset-ring inset-ring-ink/10 transition-[opacity,scale,background-color] duration-150 ease-out max-sm:hidden ${
        next ? "right-[3vw]" : "left-[3vw]"
      } ${disabled ? "cursor-default opacity-30" : "cursor-pointer hover:bg-line active:scale-[0.97]"}`}
    >
      {next ? <CaretRightIcon size={20} aria-hidden="true" /> : <CaretLeftIcon size={20} aria-hidden="true" />}
    </button>
  );
}
