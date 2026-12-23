import Image from "next/image";
import type { CSSProperties } from "react";
import type { FilmStill } from "@/lib/films/still";

/**
 * How tall the still across the page is, and how far the poster reaches up into its faded lower edge.
 * Custom properties, so the poster and the words below can be placed against them.
 */
export const stillAcrossHeight =
  // On a big screen the whole page is enlarged, and vw and vh with it, so they are divided by the scale (see globals.css).
  "[--still-height:clamp(200px,40vw/var(--page-scale),52vh/var(--page-scale))] [--still-overlap:clamp(0px,9vw-20px,96px)]";

// The still is never drawn wider than its file has pixels, which would blur it. On a screen wider than that it
// keeps its full size in the middle and its two sides fade into the page. On every other screen it spans the screen
// and the fade is 0 wide. The width is divided by the page's scale, because the scale enlarges it again (see globals.css).
// --still-side is how wide that fade is: nothing until the screen is wider than the file, then at once 12% of the still.
const sidesClass =
  "absolute inset-y-0 left-1/2 w-full max-w-[calc(var(--still-width)/var(--page-scale))] -translate-x-1/2 " +
  "[--still-side:clamp(0px,(100vw-var(--still-width))*1000,12%)] " +
  "[mask-image:linear-gradient(to_right,transparent,black_var(--still-side),black_calc(100%-var(--still-side)),transparent)]";

/**
 * A still from the film across the top of its page, sharp and at full strength, fading out toward its lower edge.
 * There is no wash over it, and no words on it: the words start where it ends.
 * It is anchored near its top, where faces usually are, so a head is not cut.
 * Put it inside a box with the classes "relative isolate" and stillAcrossHeight.
 */
export function StillAcross({ still }: { still: FilmStill }) {
  return (
    <div
      aria-hidden="true"
      data-still
      className="absolute inset-x-0 top-0 -z-10 h-(--still-height) overflow-hidden [mask-image:linear-gradient(to_bottom,black_45%,transparent)]"
      style={{ "--still-width": `${still.width}px` } as CSSProperties}
    >
      <div className={sidesClass}>
        <Image
          src={still.src}
          alt=""
          fill
          preload
          // As wide as the screen, up to the width of the file.
          sizes={`(min-width: ${still.width}px) ${still.width}px, 100vw`}
          className="object-cover object-[50%_15%]"
        />
      </div>
    </div>
  );
}
