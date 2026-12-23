"use client";

import { CheckIcon, PlusIcon } from "@phosphor-icons/react";
import { useState } from "react";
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
 *
 * Where the list is kept in the person's account, the button changes at once and the film is sent after. When the
 * account does not take it, the button changes back and the reason is said on a line of its own under the row of
 * buttons. Put the button in a row that wraps.
 */
export function WantToWatchButton({ film }: WantToWatchProps) {
  const { ready, failed, isSaved, isFull, save, remove } = useSavedFilms();
  const [problem, setProblem] = usePress();
  const saved = isSaved(film);
  // A full list takes no more films. Taking this one off still works.
  const full = isFull && !saved;
  // A list that did not load still gets its words: pressing asks for the list again, and then saves the film.
  const worded = ready || failed;

  return (
    <>
      <Button
        variant={saved ? "outlined" : "quiet"}
        aria-pressed={saved}
        // The words are hidden until the list has been read, so until then a screen reader gets the plain name.
        aria-label={worded ? undefined : "Want to watch"}
        disabled={full}
        onClick={() => setProblem(saved ? remove(film) : save(film))}
        // One width for every label, so nothing beside the button shifts when it changes.
        className="w-[168px] gap-1.5 px-0"
      >
        {/* Until the list has been read, the button keeps its place but says nothing, so it never shows the wrong word. */}
        <span className={`inline-flex items-center gap-1.5 ${worded ? "" : "invisible"}`}>
          {saved && <CheckIcon aria-hidden="true" weight="bold" className="size-4" />}
          {full ? "Want to watch is full" : "Want to watch"}
        </span>
      </Button>
      {problem && (
        <p role="alert" className="order-last basis-full text-sm text-soft">
          {problem}
        </p>
      )}
    </>
  );
}

/**
 * The reason the last press was not kept, or null. `set` takes what the press came to: the line is cleared at
 * once, and shown when that turns out to be a reason.
 */
function usePress(): [string | null, (came: Promise<string | null>) => void] {
  const [problem, setProblem] = useState<string | null>(null);
  return [
    problem,
    (came) => {
      setProblem(null);
      void came.then(setProblem);
    },
  ];
}

/** The same choice as a small round button in the corner of a poster. A saved film keeps a white tick on it. */
export function WantToWatchCorner({ film }: WantToWatchProps) {
  const { ready, isSaved, isFull, save, remove } = useSavedFilms();
  const [problem, setProblem] = usePress();
  const saved = isSaved(film);
  // Nothing is drawn until the list has been read, so a saved film never shows as unsaved first.
  if (!ready) return null;

  return (
    <>
      <PosterCorner
        label={`Want to watch ${film.title}`}
        aria-pressed={saved}
        marked={saved}
        disabled={isFull && !saved}
        title={isFull && !saved ? "Want to watch is full" : "Want to watch"}
        onClick={() => setProblem(saved ? remove(film) : save(film))}
      >
        {saved ? <CheckIcon weight="bold" className="size-4" /> : <PlusIcon weight="bold" className="size-4" />}
      </PosterCorner>
      {/* Why the account did not take the film, across the foot of the poster. */}
      {problem && (
        <p role="alert" className="absolute inset-x-0 bottom-0 rounded-b-poster bg-bg/90 px-2 py-1.5 text-xs leading-snug">
          {problem}
        </p>
      )}
    </>
  );
}
