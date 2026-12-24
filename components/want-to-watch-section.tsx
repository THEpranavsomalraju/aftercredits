"use client";

import { formatRuntime } from "@/lib/format";
import { XIcon } from "@phosphor-icons/react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/button";
import { FilmCard } from "@/components/film-card";
import { Poster } from "@/components/poster";
import { PosterCorner } from "@/components/poster-corner";
import { quietAction, ScreenTitle, SectionHead, sectionClass } from "@/components/profile-parts";
import { TonightPick } from "@/components/tonight-pick";
import { PROFILE_SAVED_SHOWN } from "@/lib/config";
import { formatCount, formatFilmCount } from "@/lib/format";
import {
  formatReleaseDate,
  orderSaved,
  SAVED_ORDERS,
  splitByRelease,
  type SavedFilm,
  type SavedOrder,
} from "@/lib/saved/model";
import { useSavedFilms, useToday } from "@/lib/saved/use-saved";

const gridClass = "grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-x-3 gap-y-4";
const quietLink =
  "cursor-pointer rounded-xs text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink";

/**
 * "Want to watch" on the profile: the films saved last as one row of posters, and a link to the whole list on
 * its own screen. A phone moves the row sideways. Films are taken off on that screen, or by logging them.
 */
export function WantToWatchRow() {
  const { films, ready, failed, retry } = useSavedFilms();
  const shown = orderSaved(films, "saved").slice(0, PROFILE_SAVED_SHOWN);

  return (
    <section aria-labelledby="want-to-watch" className={`film-layer ${sectionClass}`}>
      <SectionHead id="want-to-watch" title="Want to watch" note={ready && films.length > shown.length ? formatFilmCount(films.length) : undefined}>
        {ready && films.length > 0 && (
          <Link href="/profile/want-to-watch" aria-label={`All of Want to watch, ${formatFilmCount(films.length)}`} className={quietAction}>
            All {formatCount(films.length)}
          </Link>
        )}
      </SectionHead>

      {/* Never drawn as an empty list: the person may have hundreds of films saved. */}
      {failed && (
        <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-soft">Want to watch didn’t load.</p>
          <Button variant="quiet" onClick={retry}>
            Try again
          </Button>
        </div>
      )}

      {ready && shown.length > 0 && (
        <ul className="film-strip film-strip-small film-strip-one-line">
          {shown.map((film) => (
            <FilmCard
              key={film.filmId}
              film={{ ...film, id: film.filmId, href: film.inCatalogue ? (`/films/${film.filmId}` as Route) : undefined }}
              sizes="(min-width: 640px) 180px, 32vw"
            />
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The whole of "Want to watch", on its own screen beside the profile's side column. The films that are
 * out come first, in the order they choose. The ones still to come sit apart
 * underneath, by release date, and move up on their own once that day arrives.
 */
export function WantToWatchSection() {
  const { films, ready, failed, retry, remove } = useSavedFilms();
  // Why the account did not take a film off, when it did not. The film is back on the list by then.
  const [problem, setProblem] = useState<string | null>(null);
  const today = useToday();
  const [order, setOrder] = useState<SavedOrder>("saved");
  const [picking, setPicking] = useState(false);
  // Counts how many times the pick window has been opened. Each opening starts fresh.
  const [opening, setOpening] = useState(0);

  // The list is read in the browser, from the account or from the browser itself, so until then only the heading is drawn.
  const known = ready && today !== null;

  function takeOff(film: SavedFilm) {
    setProblem(null);
    void remove(film).then(setProblem);
  }
  const { released, upcoming } = splitByRelease(orderSaved(films, order), today ?? "");

  return (
    <section aria-labelledby="all-want-to-watch" className="mt-3">
      <div className="flex flex-wrap items-baseline gap-x-3">
        {/* Its own id: the profile's row, which is "Want to watch" too, is kept hidden in the page while this screen is open. */}
        <ScreenTitle id="all-want-to-watch">Want to watch</ScreenTitle>
        {known && released.length > 0 && (
          <p className="text-sm text-soft tabular-nums">
            {formatCount(released.length)}&nbsp;{released.length === 1 ? "film" : "films"}
          </p>
        )}
      </div>

      {/* Never drawn as an empty list: the person may have hundreds of films saved. */}
      {failed && (
        <div role="alert" className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-soft">Want to watch didn’t load.</p>
          <Button variant="quiet" onClick={retry}>
            Try again
          </Button>
        </div>
      )}

      {problem && (
        <p role="alert" className="mt-2 text-sm text-soft">
          {problem}
        </p>
      )}

      {known && films.length === 0 && (
        <p className="mt-2 max-w-[52ch] text-soft">
          Nothing here yet.{" "}
          <Link href="/films" className={quietLink}>
            Browse films
          </Link>
        </p>
      )}

      {known && released.length > 0 && (
        <>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
            <div role="group" aria-label="Order" className="flex flex-wrap items-center gap-x-4 text-sm">
              <span aria-hidden="true" className="text-soft">
                Order
              </span>
              {SAVED_ORDERS.map((choice) => (
                <button
                  key={choice.id}
                  type="button"
                  aria-pressed={choice.id === order}
                  onClick={() => setOrder(choice.id)}
                  className={`min-h-11 min-w-11 cursor-pointer rounded-xs sm:min-h-9 sm:min-w-0 ${
                    choice.id === order ? "font-semibold" : "text-soft hover:underline"
                  }`}
                >
                  {choice.label}
                </button>
              ))}
            </div>
            <Button
              variant="quiet"
              onClick={() => {
                setOpening(opening + 1);
                setPicking(true);
              }}
            >
              Pick one for tonight
            </Button>
          </div>
          <ul className={`${gridClass} mt-3`}>
            {released.map((film) => (
              <SavedCard key={film.filmId} film={film} onRemove={() => takeOff(film)}>
                {details(film)}
              </SavedCard>
            ))}
          </ul>
        </>
      )}

      {known && upcoming.length > 0 && (
        <section aria-labelledby="looking-forward-to" className={released.length > 0 ? "mt-8" : "mt-4"}>
          <h3 id="looking-forward-to" className="border-b border-line pb-2 text-sm text-soft">
            Looking forward to
          </h3>
          <ul className={`${gridClass} mt-3.5`}>
            {upcoming.map((film) => (
              <SavedCard key={film.filmId} film={film} onRemove={() => takeOff(film)} showTitle>
                {film.releaseDate ? formatReleaseDate(film.releaseDate) : "Date to be announced"}
              </SavedCard>
            ))}
          </ul>
        </section>
      )}

      {opening > 0 && <TonightPick key={opening} open={picking} films={released} onClose={() => setPicking(false)} />}
    </section>
  );
}

/** The line under a saved poster: "2019, 2h 44m", or only the part that is known. */
function details(film: SavedFilm): string {
  const parts = [film.year, film.runtime && formatRuntime(film.runtime)];
  return parts.filter(Boolean).join(", ");
}

type SavedCardProps = {
  film: SavedFilm;
  onRemove: () => void;
  /** Write the title under the poster. For films still to come, whose posters are often missing or unfamiliar. */
  showTitle?: boolean;
  /** The quiet line under the poster. */
  children: string;
};

/** One saved film: its poster, which opens the film's page when we have one, a way to remove it, and a line of detail. */
function SavedCard({ film, onRemove, showTitle = false, children }: SavedCardProps) {
  return (
    <li>
      <div className="poster-spot relative">
        <Poster
          title={film.title}
          year={film.year}
          src={film.poster}
          color={film.accent}
          href={film.inCatalogue ? (`/films/${film.filmId}` as Route) : undefined}
          sizes="(min-width: 640px) 140px, 30vw"
        />
        <PosterCorner label={`Remove ${film.title} from Want to watch`} title="Remove" onClick={onRemove}>
          <XIcon weight="bold" className="size-3.5" />
        </PosterCorner>
      </div>
      <p className="mt-1.5 text-sm leading-snug text-soft tabular-nums">
        {/* A poster with no image already has the title written on it. */}
        {showTitle && film.poster && <span className="block text-ink [overflow-wrap:anywhere]">{film.title}</span>}
        {children}
      </p>
    </li>
  );
}
