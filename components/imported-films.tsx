"use client";

import { useState } from "react";
import { Button } from "@/components/button";
import { Select } from "@/components/field";
import { Poster } from "@/components/poster";
import { Stars } from "@/components/star-rating";
import { formatCount, formatFilmCount } from "@/lib/format";
import type { KeptFilm } from "@/lib/import/model";
import { KEPT_ORDERS, keptDecades, shownKept, type KeptOrder } from "@/lib/import/shown";
import { useImportedFilms } from "@/lib/import/use-import";

const gridClass = "grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-x-3 gap-y-4";

/**
 * The films a person brought over from another place, on their profile: posters with
 * their own rating, newest watched first. They can be put in order by rating and
 * narrowed to one release decade. A long history shows a page at a time.
 *
 * Nothing is drawn when no films were brought over.
 */
export function ImportedFilms() {
  const { kept, ready } = useImportedFilms();
  const [order, setOrder] = useState<KeptOrder>("watched");
  const [chosenDecade, setChosenDecade] = useState<number | null>(null);
  const [pages, setPages] = useState(1);

  // The films live in the browser, so the server and the first moment in the browser draw nothing.
  if (!ready || kept.length === 0) return null;

  const decades = keptDecades(kept);
  // An import can be undone while a decade is chosen. A decade with no films left means every film again.
  const decade = chosenDecade !== null && decades.includes(chosenDecade) ? chosenDecade : null;
  const { films, total } = shownKept(kept, { order, decade, pages });

  return (
    <section aria-labelledby="brought-over" className="mt-10">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 id="brought-over" className="text-xl leading-tight font-semibold">
          Brought over
        </h2>
        <p className="text-sm text-soft tabular-nums">
          {decade === null ? formatFilmCount(total) : `${formatFilmCount(total)} from the ${decade}s`}
        </p>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <div role="group" aria-label="Order" className="flex flex-wrap items-center gap-x-4 text-sm">
          <span aria-hidden="true" className="text-soft">
            Order
          </span>
          {KEPT_ORDERS.map((choice) => (
            <button
              key={choice.id}
              type="button"
              aria-pressed={choice.id === order}
              onClick={() => {
                setOrder(choice.id);
                setPages(1);
              }}
              className={`min-h-11 cursor-pointer rounded-xs sm:min-h-9 ${
                choice.id === order ? "font-semibold" : "text-soft hover:underline"
              }`}
            >
              {choice.label}
            </button>
          ))}
        </div>
        {decades.length > 1 && (
          <Select
            aria-label="Release decade"
            value={decade ?? ""}
            className="w-44"
            onChange={(event) => {
              setChosenDecade(event.target.value === "" ? null : Number(event.target.value));
              setPages(1);
            }}
          >
            <option value="">Every decade</option>
            {decades.map((each) => (
              <option key={each} value={each}>
                {each}s
              </option>
            ))}
          </Select>
        )}
      </div>

      <ul className={`${gridClass} mt-3`}>
        {films.map((film) => (
          <ImportedCard key={film.tmdbId} film={film} />
        ))}
      </ul>

      {films.length < total && (
        <div className="mt-8 flex flex-col items-center gap-3">
          <p className="text-sm text-soft tabular-nums">
            Showing {formatCount(films.length)} of {formatCount(total)}
          </p>
          <Button variant="quiet" onClick={() => setPages(pages + 1)}>
            Show more
          </Button>
        </div>
      )}
    </section>
  );
}

/**
 * One film: its poster, the person's rating under it when they gave one, and its year.
 * A film with no poster is a plain block with its title written on it.
 */
function ImportedCard({ film }: { film: KeptFilm }) {
  return (
    <li>
      <Poster title={film.title} year={film.year} src={film.poster} sizes="(min-width: 640px) 140px, 30vw" />
      <p className="mt-1.5 text-sm leading-snug text-soft tabular-nums">
        {film.rating !== undefined && (
          <span className="block">
            <Stars rating={film.rating} />
          </span>
        )}
        {film.year}
      </p>
    </li>
  );
}
