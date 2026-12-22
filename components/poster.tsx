import Image from "next/image";
import Link from "next/link";
import type { Route } from "next";
import { ViewTransition } from "react";

type PosterProps = {
  title: string;
  year?: number;
  /** The poster image. Without one, the poster is a colored block with the title on it. */
  src?: string;
  /** The block color when there is no image. Any CSS color. */
  color?: string;
  /** Where the poster links to. Without one, the poster is a plain picture. */
  href?: Route;
  /** Tells the browser how wide the poster is drawn, so it picks the right image size. */
  sizes?: string;
  /** Set this when something around the poster already names the film, so it is not read out twice. */
  decorative?: boolean;
  /**
   * Give the same name to this film's poster on two pages, and the poster moves
   * and grows from one into the other when the person goes between them.
   * A name can be used once per page.
   */
  transitionName?: string;
};

// The ::after layer draws a faint light edge on top of the picture, so a dark
// poster still has an outline against the dark page. No drop shadow.
const frame =
  "@container relative block aspect-[2/3] overflow-hidden rounded-poster bg-raised " +
  "after:pointer-events-none after:absolute after:inset-0 after:rounded-poster after:inset-ring after:inset-ring-ink/10";

/** A film poster in the 2:3 shape. Its width comes from whatever it is placed in. */
export function Poster({ title, year, src, color, href, sizes = "200px", decorative = false, transitionName }: PosterProps) {
  const poster = posterElement({ title, year, src, color, href, sizes, decorative });
  if (!transitionName) return poster;
  return (
    <ViewTransition name={transitionName} share="poster-grow" default="none">
      {poster}
    </ViewTransition>
  );
}

function posterElement({ title, year, src, color, href, sizes, decorative }: PosterProps) {
  const label = year ? `${title} (${year})` : title;

  const picture = src ? (
    <Image src={src} alt="" fill sizes={sizes} className="object-cover" />
  ) : (
    <span
      className="flex size-full items-end p-2 text-sm leading-tight font-semibold text-ink"
      // The film's color, deepened toward the page background so a wall of posters stays calm.
      style={color ? { background: `color-mix(in oklch, ${color} 46%, var(--bg))` } : undefined}
    >
      {/* A very small poster has no room for the title, so it is only the color. */}
      <span className="@max-[83px]:hidden">{title}</span>
    </span>
  );

  if (decorative) {
    return (
      <span aria-hidden="true" className={frame}>
        {picture}
      </span>
    );
  }

  if (!href) {
    return (
      <span role="img" aria-label={label} className={frame}>
        {picture}
      </span>
    );
  }

  return (
    // On hover the faint edge becomes a clear white one.
    <Link
      href={href}
      aria-label={label}
      className={`${frame} after:transition-shadow after:duration-150 after:ease-out hover:after:inset-ring-2 hover:after:inset-ring-ink`}
    >
      {picture}
    </Link>
  );
}
