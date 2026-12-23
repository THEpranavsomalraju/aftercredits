"use client";

import { ArrowLeftIcon, ArrowRightIcon, DotsSixVerticalIcon, XIcon } from "@phosphor-icons/react";
import type { Route } from "next";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Button } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { FilmPicker } from "@/components/film-picker";
import { Poster } from "@/components/poster";
import { FAVOURITES_MAX } from "@/lib/config";
import { isFavourite, type Favourite } from "@/lib/favourites/model";
import { useFavourites } from "@/lib/favourites/use-favourites";
import { formatCount, formatFilmCount } from "@/lib/format";
import { useDragOrder } from "@/lib/use-drag-order";

/** The controls on a favourite that focus can be sent to. */
type FavouriteControl = "earlier" | "later" | "remove";

const arrowControl =
  "grid size-11 cursor-pointer place-items-center rounded-button text-soft transition-colors duration-150 ease-out " +
  "hover:bg-raised hover:text-ink disabled:pointer-events-none disabled:opacity-30 pointer-fine:size-9";
// A dark disc in a corner of a poster, inside a full touch target. Only a mouse, which points finely, gets the smaller size.
const cornerSpot = "absolute top-0 grid size-11 place-items-center pointer-fine:size-9";
const cornerDisc = "grid size-7 place-items-center rounded-full bg-bg/85 text-ink inset-ring inset-ring-ink/25";

/**
 * The person's favourites, on their profile: a plain row of posters, as many or as few
 * as they like, in their own order. Nothing is asked about why.
 *
 * The row is quiet until "Arrange" is pressed. Then each poster gets a way to remove it,
 * "Move earlier" and "Move later" buttons, and a handle to drag it by with a mouse or a
 * finger. Every change is read out to a screen reader.
 */
export function FavouritesSection() {
  const { favourites, ready, isFull, move, moveBy, remove } = useFavourites();
  const count = favourites.length;

  const [arranging, setArranging] = useState(false);
  const [adding, setAdding] = useState(false);
  // Counts how many times the window has been opened. Each opening starts fresh.
  const [addOpening, setAddOpening] = useState(0);
  // What just happened, read out to a screen reader.
  const [said, setSaid] = useState("");

  const sectionRef = useRef<HTMLElement>(null);
  // The favourites as they were when the add window opened, to say afterwards what it changed.
  const beforeAdding = useRef<Favourite[]>(favourites);
  // The control to put focus on once the row has been drawn again, after a move or a removal.
  const focusNext = useRef<{ filmId: string; control: FavouriteControl } | "add" | null>(null);

  // A moved poster is drawn in a new place, and a removed one is gone, so focus is put back by hand.
  useEffect(() => {
    const next = focusNext.current;
    const section = sectionRef.current;
    if (!next || !section) return;
    focusNext.current = null;
    // A full row turns "Add a film" off, so focus then goes to the button beside it.
    if (next === "add") return section.querySelector<HTMLElement>("[data-add]:enabled, [data-arrange]")?.focus();
    const item = [...section.querySelectorAll<HTMLElement>("[data-favourite]")].find((one) => one.dataset.favourite === next.filmId);
    item?.querySelector<HTMLElement>(`[data-control="${next.control}"]`)?.focus();
  });

  function announceMove(film: Favourite, position: number) {
    setSaid(`${film.title} moved to position ${formatCount(position + 1)} of ${formatCount(count)}.`);
  }

  const { drag, handleProps } = useDragOrder(sectionRef, "data-favourite", "grid", (from, to) => {
    const film = favourites[from];
    if (!film) return;
    move(film, to);
    announceMove(film, to);
  });

  /** Moves a film one place with its button, and keeps focus on a button of the same film. */
  function step(film: Favourite, from: number, places: -1 | 1) {
    const to = from + places;
    moveBy(film, places);
    announceMove(film, to);
    // At either end the button just pressed turns off, so focus goes to the other one.
    const control = to === 0 ? "later" : to === count - 1 ? "earlier" : places === -1 ? "earlier" : "later";
    focusNext.current = { filmId: film.filmId, control };
  }

  function takeOut(film: Favourite, at: number) {
    remove(film);
    setSaid(`${film.title} removed from your favourites.`);
    // Focus goes to the film that takes its place, or the one before, or the add button when none is left.
    const neighbour = favourites[at + 1] ?? favourites[at - 1];
    focusNext.current = neighbour ? { filmId: neighbour.filmId, control: "remove" } : "add";
  }

  function openAdd() {
    beforeAdding.current = favourites;
    setAddOpening(addOpening + 1);
    setAdding(true);
  }

  /** Says what the add window changed, once it has closed: the window's own words are gone by then. */
  function announceAdded() {
    const before = beforeAdding.current;
    const added = favourites.filter((film) => !isFavourite(before, film));
    const removed = before.filter((film) => !isFavourite(favourites, film));
    const films = (changed: Favourite[]) => (changed.length === 1 ? changed[0].title : formatFilmCount(changed.length));
    const parts = [added.length > 0 && `${films(added)} added to your favourites`, removed.length > 0 && `${films(removed)} removed`];
    const sentence = parts.filter(Boolean).join(", ");
    if (sentence) setSaid(`${sentence}.`);
  }

  // With nothing left to arrange, the row goes back to how it starts.
  const arrangingNow = arranging && count > 0;

  return (
    <section ref={sectionRef} id="favourites" aria-labelledby="favourites-heading" className="mt-10 scroll-mt-20">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <h2 id="favourites-heading" className="text-xl leading-tight font-semibold">
          Favourites
        </h2>
        {/* The favourites live in the browser, so the server and the first moment in the browser draw only the heading. */}
        {ready && count > 0 && (
          <div className="flex flex-wrap gap-2">
            <Button variant={arrangingNow ? "white" : "quiet"} data-arrange aria-pressed={arrangingNow} onClick={() => setArranging(!arrangingNow)}>
              {arrangingNow ? "Done" : "Arrange"}
            </Button>
            <Button variant="quiet" data-add disabled={isFull} onClick={openAdd}>
              Add a film
            </Button>
          </div>
        )}
      </div>

      {ready && count === 0 && (
        <>
          <p className="mt-2 max-w-[52ch] text-soft">
            The films you love most, as few or as many as {formatCount(FAVOURITES_MAX)}, in whatever order you like.
          </p>
          <Button variant="quiet" data-add onClick={openAdd} className="mt-4">
            Add a film
          </Button>
        </>
      )}

      {ready && count > 0 && (
        <ul
          // Four to a row on a phone, three while arranging so the buttons have room. On a wide screen every one fits in a single row.
          // Between the two, a touch screen needs posters wide enough for two full-size buttons while arranging.
          className={`mt-4 grid gap-2.5 lg:grid-cols-[repeat(var(--most),minmax(0,1fr))] ${
            arrangingNow
              ? "grid-cols-3 sm:grid-cols-[repeat(auto-fill,96px)] sm:pointer-fine:grid-cols-[repeat(auto-fill,84px)]"
              : "grid-cols-4 sm:grid-cols-[repeat(auto-fill,84px)]"
          } ${drag ? "select-none" : ""}`}
          style={{ "--most": FAVOURITES_MAX } as CSSProperties}
        >
          {favourites.map((film, at) => {
            const carried = drag?.from === at;
            const landsHere = drag !== null && drag.to === at && drag.to !== drag.from;
            return (
              <li
                key={film.filmId}
                data-favourite={film.filmId}
                className={`relative rounded-poster ${carried ? "z-10" : ""} ${
                  // The place a carried poster would take is marked with a line around it.
                  landsHere ? "outline-2 outline-offset-4 outline-ink" : ""
                }`}
              >
                <Poster
                  title={film.title}
                  year={film.year}
                  src={film.poster}
                  color={film.accent}
                  // While arranging, a poster is something to move, not a link to follow.
                  href={film.inCatalogue && !arrangingNow ? (`/films/${film.filmId}` as Route) : undefined}
                  sizes="(min-width: 640px) 84px, 30vw"
                />

                {arrangingNow && (
                  <>
                    {/* Only a pointer uses the handle. The keyboard and screen readers have the two move buttons. */}
                    <span
                      aria-hidden="true"
                      title="Drag to reorder"
                      {...handleProps(at)}
                      // touch-none keeps a finger on the handle from scrolling the page instead.
                      className={`${cornerSpot} left-0 touch-none select-none [-webkit-touch-callout:none] ${
                        carried ? "cursor-grabbing" : "cursor-grab"
                      } ${count === 1 ? "hidden" : ""}`}
                    >
                      <span className={cornerDisc}>
                        <DotsSixVerticalIcon weight="bold" className="size-4" />
                      </span>
                    </span>
                    <button
                      type="button"
                      data-control="remove"
                      aria-label={`Remove ${film.title} from your favourites`}
                      title="Remove"
                      onClick={() => takeOut(film, at)}
                      className={`${cornerSpot} right-0 cursor-pointer`}
                    >
                      <span aria-hidden="true" className={cornerDisc}>
                        <XIcon weight="bold" className="size-4" />
                      </span>
                    </button>
                    {count > 1 && (
                      <div className="mt-0.5 flex justify-center">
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
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {ready && isFull && (
        <p className="mt-3 max-w-[52ch] text-sm text-soft">That is every favourite a profile holds. Remove one to add another.</p>
      )}

      <p aria-live="polite" className="sr-only">
        {said}
      </p>

      {addOpening > 0 && (
        <AddFavouritesWindow
          key={addOpening}
          open={adding}
          onClose={() => {
            setAdding(false);
            announceAdded();
            // The button that opened the window may have been drawn again somewhere else, so focus is put back by hand.
            focusNext.current = "add";
          }}
        />
      )}
    </section>
  );
}

/**
 * The window that adds favourites. It is the film search double bills use, with each
 * poster a switch: press a film to add it, press it again to take it back. It stays
 * open, so several can be added in one go. Give it a new `key` each time it opens.
 */
function AddFavouritesWindow({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { favourites, isFavourite, isFull, add, remove } = useFavourites();
  const count = favourites.length;

  return (
    <Dialog open={open} onClose={onClose} title="Add to favourites">
      <FilmPicker
        label="Search for a film to add to your favourites"
        intro="Press a film to add it. Press it again to take it back."
        isPicked={isFavourite}
        whyNot={() => (isFull ? "your favourites are full" : null)}
        onPick={(film) => (isFavourite(film) ? remove(film) : add(film))}
      />
      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-5 gap-y-3 border-t border-line pt-4">
        <p role="status" className="text-sm text-soft tabular-nums">
          {formatCount(count)} of {formatCount(FAVOURITES_MAX)} favourites.
          {isFull && " That is every one a profile holds."}
        </p>
        <Button onClick={onClose}>Done</Button>
      </div>
    </Dialog>
  );
}
