"use client";

import { CheckIcon, PlusIcon } from "@phosphor-icons/react";
import { Button } from "@/components/button";
import { PosterCorner } from "@/components/poster-corner";
import type { FilmToSave } from "@/lib/saved/model";
import { useSavedFilms } from "@/lib/saved/use-saved";

type WantToWatchProps = {
  /** The film, with the few details the list keeps to draw it later. */
  film: FilmToSave;
};

/**
 * Saves a film to watch later, or takes it off the list again.
 * A quiet button, so "Log this film" stays the main one beside it.
 */
export function WantToWatchButton({ film }: WantToWatchProps) {
  const { ready, isSaved, isFull, save, remove } = useSavedFilms();
  const saved = isSaved(film);
  // A full list takes no more films. Taking this one off still works.
  const full = isFull && !saved;

  return (
    <Button
      variant={saved ? "outlined" : "quiet"}
      aria-pressed={saved}
      // The words are hidden until the list has been read, so until then a screen reader gets the plain name.
      aria-label={ready ? undefined : "Want to watch"}
      disabled={full}
      onClick={() => (saved ? remove(film) : save(film))}
      // One width for every label, so nothing beside the button shifts when it changes.
      className="w-[168px] gap-1.5 px-0"
    >
      {/* Until the list has been read, the button keeps its place but says nothing, so it never shows the wrong word. */}
      <span className={`inline-flex items-center gap-1.5 ${ready ? "" : "invisible"}`}>
        {saved && <CheckIcon aria-hidden="true" weight="bold" className="size-4" />}
        {full ? "Your list is full" : saved ? "On your list" : "Want to watch"}
      </span>
    </Button>
  );
}

/** The same choice as a small round button in the corner of a poster. A saved film keeps a white tick on it. */
export function WantToWatchCorner({ film }: WantToWatchProps) {
  const { ready, isSaved, isFull, save, remove } = useSavedFilms();
  const saved = isSaved(film);
  // Nothing is drawn until the list has been read, so a saved film never shows as unsaved first.
  if (!ready) return null;

  return (
    <PosterCorner
      label={`Want to watch ${film.title}`}
      aria-pressed={saved}
      marked={saved}
      disabled={isFull && !saved}
      title={saved ? "On your list" : isFull ? "Your list is full" : "Want to watch"}
      onClick={() => (saved ? remove(film) : save(film))}
    >
      {saved ? <CheckIcon weight="bold" className="size-4" /> : <PlusIcon weight="bold" className="size-4" />}
    </PosterCorner>
  );
}
