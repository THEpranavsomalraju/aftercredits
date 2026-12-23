"use client";

import { ArrowLeftIcon, ArrowRightIcon, DotsSixVerticalIcon, XIcon } from "@phosphor-icons/react";
import type { Route } from "next";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { PickStep } from "@/components/double-bill-window";
import { Poster } from "@/components/poster";
import { PosterCorner } from "@/components/poster-corner";
import { FAVOURITES_MAX } from "@/lib/config";
import { hasEveryFavourite, isFavourite } from "@/lib/favourites/model";
import { useFavourites } from "@/lib/favourites/use-favourites";
import { formatCount } from "@/lib/format";
import type { FilmToSave } from "@/lib/saved/model";
import { useDragToPlace } from "@/lib/use-drag-to-place";

/** The controls on a film that focus can be sent to. */
type FilmControl = "earlier" | "later" | "remove";

const arrowControl =
  "grid size-11 cursor-pointer place-items-center rounded-button text-soft transition-colors duration-150 ease-out " +
  "hover:bg-raised hover:text-ink disabled:pointer-events-none disabled:opacity-30";

/**
 * The person's favourites, on their profile: a plain row of posters they pick,
 * in the order they choose. "Arrange" shows the controls: a film is moved with
 * its two arrow buttons or dragged by its handle, and removed with its cross.
 * Every change is read out to a screen reader.
 */
export function FavouritesSection() {
  const { films, ready, add, remove, move } = useFavourites();
  const count = films.length;
  const full = hasEveryFavourite(films);

  const [arranging, setArranging] = useState(false);
  const [picking, setPicking] = useState(false);
  // Counts how many times the window has been opened. Each opening starts fresh.
  const [opening, setOpening] = useState(0);
  // What just happened, read out to a screen reader.
  const [said, setSaid] = useState("");

  const sectionRef = useRef<HTMLElement>(null);
  // The control to put focus on once the films have been drawn again, after a change.
  const focusNext = useRef<{ filmId: string; control: FilmControl } | "add" | "arrange" | null>(null);

  const { drag, ...handle } = useDragToPlace(sectionRef, (filmId, to) => {
    const film = films.find((one) => one.filmId === filmId);
    if (film) moveTo(film, to);
  });

  // A moved film is drawn in a new place, and a removed film is gone, so focus is put back by hand.
  useEffect(() => {
    const next = focusNext.current;
    const section = sectionRef.current;
    if (!next || !section) return;
    focusNext.current = null;
    if (typeof next === "string") return section.querySelector<HTMLElement>(`[data-control="${next}"]`)?.focus();
    const film = [...section.querySelectorAll<HTMLElement>("[data-place]")].find((one) => one.dataset.place === next.filmId);
    film?.querySelector<HTMLElement>(`[data-control="${next.control}"]`)?.focus();
  });

  function openPicker() {
    setOpening(opening + 1);
    setPicking(true);
  }

  function pick(film: FilmToSave) {
    add(film);
    setSaid(`${film.title} added to your favourites.`);
    setPicking(false);
    // The last film turns the "Add" button off, so focus then goes to the button beside it.
    focusNext.current = count + 1 >= FAVOURITES_MAX ? "arrange" : "add";
  }

  function moveTo(film: FilmToSave, position: number) {
    move(film, position);
    setSaid(`${film.title} moved to position ${formatCount(position + 1)} of ${formatCount(count)}.`);
  }

  /** Moves a film one place with its button, and keeps focus on a button of the same film. */
  function step(film: FilmToSave, from: number, places: -1 | 1) {
    const to = from + places;
    moveTo(film, to);
    // At either end the button just pressed turns off, so focus goes to the other one.
    const control = to === 0 ? "later" : to === count - 1 ? "earlier" : places === -1 ? "earlier" : "later";
    focusNext.current = { filmId: film.filmId, control };
  }

  function takeOut(film: FilmToSave, at: number) {
    remove(film);
    setSaid(`${film.title} removed from your favourites.`);
    // Focus goes to the film that takes this one's place, or the one before it, so it is never lost.
    const neighbor = films[at + 1] ?? films[at - 1];
    focusNext.current = neighbor ? { filmId: neighbor.filmId, control: "remove" } : "add";
    if (!neighbor) setArranging(false);
  }

  return (
    <section ref={sectionRef} id="favourites" aria-labelledby="favourites-heading" className="mt-10 scroll-mt-20">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h2 id="favourites-heading" className="text-xl leading-tight font-semibold">
          Favourites
        </h2>
        {/* The films live in the browser, so the server and the first moment in the browser draw only the heading. */}
        {ready && count > 0 && (
          <div className="flex flex-wrap gap-2">
            <Button variant="quiet" data-control="arrange" onClick={() => setArranging(!arranging)}>
              {arranging ? "Done" : "Arrange"}
            </Button>
            <Button variant="quiet" data-control="add" disabled={full} onClick={openPicker}>
              Add a favourite
            </Button>
          </div>
        )}
      </div>

      {ready && count === 0 && (
        <>
          <p className="mt-2 max-w-[52ch] text-soft">
            Films you love, in any order you like. Pick one or up to {formatCount(FAVOURITES_MAX)}.
          </p>
          <Button variant="quiet" data-control="add" onClick={openPicker} className="mt-4">
            Add a favourite
          </Button>
        </>
      )}

      {ready && count > 0 && (
        <ul
          // 96px is wide enough for the two 44px arrows, and fits three posters across on a 360px phone.
          className={`mt-4 grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-x-3 gap-y-4 ${drag ? "select-none" : ""}`}
        >
          {films.map((film, at) => {
            const carried = drag?.id === film.filmId;
            const landsHere = drag !== null && drag.to === at && drag.to !== drag.from;
            return (
              <li
                key={film.filmId}
                data-place={film.filmId}
                className={`relative rounded-poster ${carried ? "z-10" : ""} ${
                  // The place a carried film would take is marked with a line around it.
                  landsHere ? "outline-2 outline-offset-4 outline-ink" : ""
                }`}
                style={carried ? { transform: `translate(${drag.dx}px, ${drag.dy}px)` } : undefined}
              >
                <div className="poster-spot relative">
                  <Poster
                    title={film.title}
                    year={film.year}
                    src={film.poster}
                    color={film.accent}
                    // While arranging, a press near a control must not open the film.
                    href={film.inCatalogue && !arranging ? (`/films/${film.filmId}` as Route) : undefined}
                    sizes="(min-width: 640px) 140px, 45vw"
                  />
                  {arranging && (
                    <>
                      {/* Only a pointer uses the handle. The keyboard and screen readers have the two move buttons. */}
                      {count > 1 && (
                        <span
                          aria-hidden="true"
                          title="Drag to reorder"
                          onPointerDown={(event) => handle.start(event, film.filmId, at)}
                          onPointerMove={handle.move}
                          onPointerUp={handle.end}
                          onPointerCancel={handle.cancel}
                          // touch-none keeps a finger on the handle from scrolling the page instead.
                          className={`absolute top-0 left-0 grid size-11 touch-none place-items-center select-none [-webkit-touch-callout:none] ${
                            carried ? "cursor-grabbing" : "cursor-grab"
                          }`}
                        >
                          <span className="grid size-7 place-items-center rounded-full bg-ink text-bg">
                            <DotsSixVerticalIcon weight="bold" className="size-4" />
                          </span>
                        </span>
                      )}
                      <PosterCorner
                        marked
                        data-control="remove"
                        label={`Remove ${film.title} from your favourites`}
                        title="Remove"
                        onClick={() => takeOut(film, at)}
                      >
                        <XIcon weight="bold" className="size-3.5" />
                      </PosterCorner>
                    </>
                  )}
                </div>
                {arranging && count > 1 && (
                  <div className="mt-1 flex justify-center">
                    <button
                      type="button"
                      data-control="earlier"
                      aria-label={`Move ${film.title} earlier`}
                      title="Move earlier"
                      disabled={at === 0}
                      onClick={() => step(film, at, -1)}
                      className={arrowControl}
                    >
                      <ArrowLeftIcon aria-hidden="true" weight="bold" className="size-4" />
                    </button>
                    <button
                      type="button"
                      data-control="later"
                      aria-label={`Move ${film.title} later`}
                      title="Move later"
                      disabled={at === count - 1}
                      onClick={() => step(film, at, 1)}
                      className={arrowControl}
                    >
                      <ArrowRightIcon aria-hidden="true" weight="bold" className="size-4" />
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {ready && full && (
        <p className="mt-4 max-w-[52ch] text-sm text-soft">
          That is every favourite a profile holds. Remove one to add another.
        </p>
      )}

      <p aria-live="polite" className="sr-only">
        {said}
      </p>

      {opening > 0 && (
        <Dialog key={opening} open={picking} onClose={() => setPicking(false)} title="Add a favourite">
          <PickStep
            label="Search for a favourite film"
            intro="Pick a film you love."
            whyNot={(film) => (isFavourite(films, film) ? "already a favourite" : null)}
            onPick={pick}
          />
        </Dialog>
      )}
    </section>
  );
}
