"use client";

import { CheckIcon } from "@phosphor-icons/react";
import { useFavourites } from "@/lib/favourites/use-favourites";
import type { FilmToSave } from "@/lib/saved/model";

type FavouriteButtonProps = {
  /** The film, with the few details the favourites row keeps to draw it later. */
  film: FilmToSave;
};

/**
 * Adds a film to the person's favourites from its own page, or takes it out again.
 * A line of text under the film's buttons, not one more button, so the row above stays as it was.
 */
export function FavouriteButton({ film }: FavouriteButtonProps) {
  const { ready, isFavourite, isFull, add, remove } = useFavourites();
  const chosen = isFavourite(film);
  // A full row takes no more films. Taking this one out still works.
  const full = isFull && !chosen;

  return (
    <button
      type="button"
      aria-pressed={chosen}
      // The words are hidden until the favourites have been read, so until then a screen reader gets the plain name.
      aria-label={ready ? undefined : "Add to favourites"}
      // Until they have been read it is not known whether a press would add the film or take it out, so there is no
      // press: one made then was always taken as adding, and did nothing to a film that was already a favourite.
      disabled={!ready || full}
      onClick={() => (chosen ? remove(film) : add(film))}
      className={`mt-2 inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xs text-sm underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink disabled:cursor-default disabled:no-underline pointer-fine:min-h-9 ${
        chosen ? "text-ink" : "text-soft max-md:text-ink"
      }`}
    >
      {/* Until the favourites have been read, the control keeps its place but says nothing, so it never shows the wrong word. */}
      <span className={`inline-flex items-center gap-1.5 ${ready ? "" : "invisible"}`}>
        {chosen && <CheckIcon aria-hidden="true" weight="bold" className="size-4" />}
        {full ? "Favourites are full" : chosen ? "In your favourites" : "Add to favourites"}
      </span>
    </button>
  );
}
