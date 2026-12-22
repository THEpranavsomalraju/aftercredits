"use client";

import { formatRuntime } from "@/lib/format";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import { Button, buttonClass } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { Poster } from "@/components/poster";
import { countFitting, pickForTonight, TONIGHT_CHOICES, type SavedFilm, type TonightChoice } from "@/lib/saved/model";

type TonightPickProps = {
  open: boolean;
  /** The saved films that are out. */
  films: SavedFilm[];
  onClose: () => void;
};

/**
 * "Pick one for tonight": say how much time there is, and get one film from the
 * list. "Another" draws again. The film simply changes. Nothing spins.
 */
export function TonightPick({ open, films, onClose }: TonightPickProps) {
  const [choice, setChoice] = useState<TonightChoice | null>(null);
  const [film, setFilm] = useState<SavedFilm | null>(null);

  function draw(time: TonightChoice) {
    setChoice(time);
    // Passing the film on show keeps "Another" from drawing it twice in a row.
    setFilm(pickForTonight(films, time, Math.random, film?.filmId));
  }

  const chosen = TONIGHT_CHOICES.find((option) => option.id === choice);
  const others = choice ? countFitting(films, choice) - 1 : 0;

  return (
    <Dialog open={open} onClose={onClose} title="Pick one for tonight">
      <fieldset>
        <legend className="text-sm text-soft">How much time do you have?</legend>
        <div className="mt-1.5 flex flex-wrap gap-2">
          {TONIGHT_CHOICES.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={option.id === choice}
              onClick={() => draw(option.id)}
              className={`inline-flex min-h-11 cursor-pointer items-center rounded-button px-3 text-sm transition-colors duration-150 ease-out sm:min-h-9 ${
                option.id === choice
                  ? "bg-raised text-ink inset-ring inset-ring-ink"
                  : "text-soft inset-ring inset-ring-line hover:text-ink"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </fieldset>

      {/* Read out when it changes, so "Another" is not silent to a screen reader. */}
      <div aria-live="polite" className="mt-5 min-h-[212px]">
        {chosen && !film && (
          <p className="max-w-[44ch] text-soft">
            {chosen.id === "any"
              ? "No film on your list is out yet."
              : `Nothing on your list fits “${chosen.label}”. Films with no known runtime only come up under “Any length”.`}
          </p>
        )}

        {film && (
          <div className="grid grid-cols-[clamp(96px,30%,140px)_minmax(0,1fr)] items-start gap-x-5">
            <Poster title={film.title} year={film.year} src={film.poster} color={film.accent} sizes="140px" decorative />
            <div>
              <p className="text-2xl leading-tight font-semibold text-balance [overflow-wrap:anywhere]">{film.title}</p>
              <p className="mt-1.5 text-soft tabular-nums">
                {[film.year, film.runtime ? formatRuntime(film.runtime) : "Runtime not known"].filter(Boolean).join(", ")}
              </p>
              <div className="mt-5 flex flex-wrap gap-3">
                <Button variant="quiet" disabled={others === 0} onClick={() => choice && draw(choice)}>
                  Another
                </Button>
                {film.inCatalogue && (
                  <Link href={`/films/${film.filmId}` as Route} onClick={onClose} className={buttonClass("white")}>
                    Open film
                  </Link>
                )}
              </div>
              {others === 0 && <p className="mt-3 text-sm text-soft">The only film on your list that fits.</p>}
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
