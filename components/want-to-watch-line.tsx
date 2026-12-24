"use client";

import { CheckIcon } from "@phosphor-icons/react";
import { useState } from "react";
import type { FilmToSave } from "@/lib/saved/model";
import { useSavedFilms } from "@/lib/saved/use-saved";

/**
 * Want to watch as one quiet line under a poster, for a shelf of films the reader has not seen. It is the same
 * list as every other Want to watch button (lib/saved/use-saved.ts): pressing saves the film or takes it off
 * again, the line changes at once, and when the account does not take it the line changes back and says why.
 */
export function WantToWatchLine({ film }: { film: FilmToSave }) {
  const { ready, failed, isSaved, isFull, save, remove } = useSavedFilms();
  const [problem, setProblem] = useState<string | null>(null);
  const saved = isSaved(film);
  // A full list takes no more films. Taking this one off still works.
  const full = isFull && !saved;
  // Until the list has been read the line keeps its place but says nothing, so it never shows the wrong word.
  const worded = ready || failed;

  return (
    <>
      <button
        type="button"
        aria-pressed={saved}
        aria-label={`Want to watch ${film.title}`}
        disabled={full}
        onClick={() => {
          setProblem(null);
          void (saved ? remove(film) : save(film)).then(setProblem);
        }}
        className={`tap-room mt-1 block cursor-pointer rounded-xs text-left text-sm transition-colors duration-150 ease-out hover:text-ink disabled:pointer-events-none disabled:opacity-40 ${
          saved ? "text-ink" : "text-soft underline decoration-line underline-offset-4"
        }`}
      >
        <span className={`inline-flex items-center gap-1 ${worded ? "" : "invisible"}`}>
          {saved && <CheckIcon aria-hidden="true" weight="bold" className="size-3.5 shrink-0" />}
          {full ? "Want to watch is full" : "Want to watch"}
        </span>
      </button>
      {problem && (
        <p role="alert" className="mt-1 text-sm text-soft">
          {problem}
        </p>
      )}
    </>
  );
}
