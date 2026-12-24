"use client";

import { useState } from "react";
import { Button } from "@/components/button";
import { MeOnFilmWindow } from "@/components/me-on-film";
import { YouOnFilm } from "@/components/you-on-film";
import type { Card } from "@/lib/card/card";

/**
 * "<Name> on film" on someone else's profile: one button, and the same window a person's own card opens in
 * (components/me-on-film.tsx), with their card in it to read and turn over.
 *
 * The card was printed on the server from the logs others are shown (lib/card/visitor.ts), so there is nothing
 * private in it to leave out. A visitor gets no reveal before it, and no "Save as a picture": the picture is the
 * owner's to pass on.
 */
export function PersonOnFilm({ card }: { card: Card }) {
  const [open, setOpen] = useState(false);
  // Counts how many times the window has been opened. Each opening draws the card afresh.
  const [opening, setOpening] = useState(0);

  return (
    <>
      <Button
        variant="quiet"
        className="mt-2 max-lg:min-w-[118px] lg:w-full"
        onClick={() => {
          setOpening(opening + 1);
          setOpen(true);
        }}
      >
        {card.name}
      </Button>
      {opening > 0 && (
        <MeOnFilmWindow open={open} onClose={() => setOpen(false)} label={card.name}>
          {/* No picture to save: with `still` null and `stillIsCard` false the card offers none. */}
          <YouOnFilm key={opening} card={card} still={null} stillIsCard={false} standIn={false} className="yof-in-window yof-quiet" />
        </MeOnFilmWindow>
      )}
    </>
  );
}
