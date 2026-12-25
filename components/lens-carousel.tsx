"use client";

import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { LensStage, type LensSlide, type LensStageHandle } from "@/components/lens-stage";
import { PageTint } from "@/components/page-tint";

type LensCarouselProps = {
  /** Names the carousel for screen readers. */
  label: string;
  /** What stands over the posters: the page's or the section's heading. */
  heading: ReactNode;
  /** Keep this the same between renders, or the stage is rebuilt and goes back to the first poster. */
  slides: LensSlide[];
  /** Called when the person clicks or taps the poster in the middle. */
  onOpen: (index: number) => void;
  /** The words about the film in the middle, for the index it is given. */
  children: (index: number) => ReactNode;
};

/**
 * A carousel of posters with everything around the stage: the heading, the arrow buttons, the arrow keys, and
 * the words about whichever film is in the middle. The posters are drawn by LensStage. The page takes the
 * middle film's color.
 *
 * The arrows, the arrow keys and a click on a neighbouring poster all move the same way: one film along, with
 * the stage's one motion (LensStage's `step`).
 */
export function LensCarousel({ label, heading, slides, onOpen, children }: LensCarouselProps) {
  const stage = useRef<LensStageHandle>(null);
  const [current, setCurrent] = useState(0);

  // Left and right arrow keys move the carousel, unless the person is typing, in a dialog, or on a row of tabs, where the arrows choose a tab.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      const target = event.target as HTMLElement;
      if (!step || target.closest("input, textarea, select, dialog, [role=tablist]")) return;
      event.preventDefault();
      stage.current?.step(step);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // A new set of slides may be shorter than the one before it.
  const index = Math.min(current, slides.length - 1);
  const slide = slides[index];

  return (
    <section aria-roledescription="carousel" aria-label={label}>
      {/* The whole page takes the color of the centered film. */}
      <PageTint color={slide.color} />
      {heading}

      <div className="relative mt-3">
        <LensStage ref={stage} slides={slides} onChange={setCurrent} onOpen={onOpen} />
        <ArrowButton direction="previous" onClick={() => stage.current?.step(-1)} />
        <ArrowButton direction="next" onClick={() => stage.current?.step(1)} />
      </div>

      {/* What is in the middle right now. Screen readers hear it change, because the live region itself stays while its content is replaced. */}
      <div aria-live="polite">
        <div key={slide.id} className="settle px-4 text-center">
          {children(index)}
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
