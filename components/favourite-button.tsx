"use client";

import { CheckIcon } from "@phosphor-icons/react";
import { Button } from "@/components/button";
import { hasEveryFavourite, isFavourite } from "@/lib/favourites/model";
import { useFavourites } from "@/lib/favourites/use-favourites";
import type { FilmToSave } from "@/lib/saved/model";

type FavouriteButtonProps = {
  /** The film, with the few details the favourites keep to draw it later. */
  film: FilmToSave;
};

/** Puts a film in the favourites on the person's profile, or takes it out again. */
export function FavouriteButton({ film }: FavouriteButtonProps) {
  const { films, ready, add, remove } = useFavourites();
  const picked = isFavourite(films, film);
  // A full row takes no more films. Taking this one out still works.
  const full = hasEveryFavourite(films) && !picked;

  return (
    <Button
      variant={picked ? "outlined" : "quiet"}
      aria-pressed={picked}
      // One name whatever the state, because "pressed" already says whether it is a favourite.
      aria-label={full ? undefined : "Favourite"}
      disabled={full}
      onClick={() => (picked ? remove(film) : add(film))}
      // As wide as the buttons beside it, so nothing shifts when the words change.
      className="w-[168px] px-0"
    >
      {/* Until the favourites have been read, the button keeps its place but says nothing, so it never shows the wrong word. */}
      <span className={`inline-flex items-center gap-1.5 ${ready ? "" : "invisible"}`}>
        {picked && <CheckIcon aria-hidden="true" weight="bold" className="size-4" />}
        {full ? "Favourites are full" : picked ? "Favourite" : "Add to favourites"}
      </span>
    </Button>
  );
}
