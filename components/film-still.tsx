import Image from "next/image";
import type { FilmStill } from "@/lib/films/still";

// Three ways to show a film's still at the top of its page, for issue #221. The owner picks one, and the others go.
// None of them puts a wash over the picture, and none of them leaves the picture behind text.

/**
 * How tall the still across the page is, and how far the poster reaches up into its faded lower edge.
 * Custom properties, so the poster and the words below can be placed against them.
 */
export const stillAcrossHeight =
  // On a big screen the whole page is enlarged, and vw and vh with it, so they are divided by the scale (see globals.css).
  "[--still-height:clamp(200px,40vw/var(--page-scale),52vh/var(--page-scale))] [--still-overlap:clamp(0px,9vw-20px,96px)]";

/**
 * Treatment a. The still across the top of the page, sharp and at full strength, fading out toward its lower edge.
 * It is anchored near its top, where faces usually are, so a head is not cut.
 * Put it inside a box with the classes "relative isolate" and stillAcrossHeight.
 */
export function StillAcross({ still }: { still: FilmStill }) {
  return (
    <div
      aria-hidden="true"
      data-still
      className="absolute inset-x-0 top-0 -z-10 h-(--still-height) overflow-hidden [mask-image:linear-gradient(to_bottom,black_45%,transparent)]"
    >
      <Image src={still.src} alt="" fill preload sizes="100vw" className="object-cover object-[50%_15%]" />
    </div>
  );
}

/**
 * Treatment b. The whole still in its own frame, in its true shape, with the same faint edge a poster has.
 * Its width comes from whatever it is placed in. "sizes" tells the browser how wide that is.
 */
export function StillFrame({ still, sizes }: { still: FilmStill; sizes: string }) {
  return (
    <span
      aria-hidden="true"
      data-still
      className="relative block overflow-hidden rounded-poster bg-raised after:pointer-events-none after:absolute after:inset-0 after:rounded-poster after:inset-ring after:inset-ring-ink/10"
      style={{ aspectRatio: `${still.width} / ${still.height}` }}
    >
      <Image src={still.src} alt="" fill preload sizes={sizes} className="object-cover" />
    </span>
  );
}

/**
 * Treatment c. The still across the top as in treatment a, but printed in two tones: dark where the picture
 * is dark, and the film's own color where it is light. Every film's still then belongs to its page, whatever
 * its colors were, and a film in black and white is treated like any other.
 * Put it inside a box with the classes "relative isolate" and stillAcrossHeight.
 */
export function StillDuotone({ still }: { still: FilmStill }) {
  return (
    <div
      aria-hidden="true"
      data-still
      // The background is what white in the picture becomes. Multiplying the gray picture into it gives the two tones.
      className="absolute inset-x-0 top-0 -z-10 h-(--still-height) overflow-hidden bg-accent [mask-image:linear-gradient(to_bottom,black_45%,transparent)]"
    >
      <Image src={still.src} alt="" fill preload sizes="100vw" className="object-cover object-[50%_15%] mix-blend-multiply contrast-110 grayscale" />
    </div>
  );
}
