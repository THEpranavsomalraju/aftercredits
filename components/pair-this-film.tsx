"use client";

import type { Route } from "next";
import Link from "next/link";
import { Fragment, useState } from "react";
import { Button } from "@/components/button";
import { ProgrammeWindow } from "@/components/double-bill-window";
import { pairedWith } from "@/lib/double-bills/model";
import { useDoubleBills } from "@/lib/double-bills/use-double-bills";
import type { FilmToSave } from "@/lib/saved/model";

type PairThisFilmProps = {
  /** The film, with the few details a double bill keeps to draw it later. */
  film: FilmToSave;
};

/** Opens the window that programmes a double bill, with this film already in place as the one that plays first. */
export function PairThisFilmButton({ film }: PairThisFilmProps) {
  const [open, setOpen] = useState(false);
  // Counts how many times the window has been opened. Each opening starts fresh.
  const [opening, setOpening] = useState(0);

  return (
    <>
      <Button
        variant="quiet"
        onClick={() => {
          setOpening(opening + 1);
          setOpen(true);
        }}
        // As wide as the two buttons beside it, so they line up when the row wraps.
        className="w-[168px] px-0"
      >
        Pair this film
      </Button>
      {opening > 0 && <ProgrammeWindow key={opening} open={open} startWith={film} onClose={() => setOpen(false)} />}
    </>
  );
}

/** A quiet line on a film's page that names the films the person has paired it with. Nothing when there are none. */
export function PairedWithLine({ film }: PairThisFilmProps) {
  const { bills, ready } = useDoubleBills();
  const others = pairedWith(bills, film);
  if (!ready || others.length === 0) return null;

  return (
    <p className="mt-3 max-w-[52ch] text-sm text-soft [overflow-wrap:anywhere]">
      You paired this with{" "}
      {others.map((other, at) => (
        <Fragment key={other.filmId}>
          {/* "A", "A and B", "A, B and C". */}
          {at > 0 && (at === others.length - 1 ? " and " : ", ")}
          {other.inCatalogue ? (
            <Link
              href={`/films/${other.filmId}` as Route}
              className="rounded-xs text-ink underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:decoration-ink"
            >
              {other.title}
            </Link>
          ) : (
            <span className="text-ink">{other.title}</span>
          )}
        </Fragment>
      ))}
    </p>
  );
}
