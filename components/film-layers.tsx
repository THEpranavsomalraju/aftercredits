import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { FilmCard } from "@/components/film-card";
import { Poster } from "@/components/poster";
import { FILMS_ROW_SIZE } from "@/lib/config";
import { crewAddress } from "@/lib/films/crew";
import type { AnniversaryLayer, BillFilm, BillLayer, DirectorLayer, FilmLayers, PlaceLayer } from "@/lib/films/layers";
import { filmsAddress } from "@/lib/films/query";
import type { ListedFilm } from "@/lib/films/types";
import { formatFilmCount, formatRuntime } from "@/lib/format";
import type { SavedFilm } from "@/lib/saved/model";

// The layers of the Films page, above every film: what the person saved, what is in cinemas, and the day's
// programme. Each one is drawn only when it has films. lib/films/layers.ts says where they come from.

const headingClass = "text-xl leading-[1.3] font-semibold tracking-[-0.01em]";
const eyebrowClass = "mb-0.5 text-sm font-medium text-soft";
const whyClass = "font-read text-[17px] leading-[1.3] text-soft";
const linkClass = "rounded-xs transition-colors duration-150 ease-out hover:underline hover:underline-offset-4";

type LayerProps = {
  /** Names the layer for its heading, and must be different for each layer on the page. */
  id: string;
  heading: ReactNode;
  /** A small line over the heading that says what kind of layer this is, where the heading itself is a name. */
  eyebrow?: string;
  /** The quiet line beside the heading: why these films, in a few words. */
  why?: string;
  /** The link at the end of the heading's line, to the rest of what the row is from. */
  more?: { href: Route; label: string; name?: string };
  children: ReactNode;
};

/** One layer: a heading with its line, and what is under it. */
export function Layer({ id, heading, eyebrow, why, more, children }: LayerProps) {
  return (
    <section aria-labelledby={eyebrow ? `${id}-kind ${id}` : id} className="film-layer mt-[34px] sm:mt-11">
      {eyebrow && (
        <p id={`${id}-kind`} className={eyebrowClass}>
          {eyebrow}
        </p>
      )}
      <div className="mb-3.5 flex flex-wrap items-baseline gap-x-3.5 gap-y-1.5">
        <h2 id={id} className={headingClass}>
          {heading}
        </h2>
        {why && <p className={whyClass}>{why}</p>}
        {more && (
          <Link
            href={more.href}
            aria-label={more.name}
            // The ::after makes the place to press 44 pixels tall, though the words are small.
            className="relative ml-auto text-sm whitespace-nowrap text-soft transition-colors duration-150 ease-out after:absolute after:top-1/2 after:left-1/2 after:h-11 after:w-full after:min-w-11 after:-translate-1/2 hover:text-ink"
          >
            {more.label}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

/**
 * A row of posters. On a phone it is a strip the thumb moves. On a wider screen `oneLine` keeps it to the
 * films that fit across the page, and without it the films wrap, as the wall of every film does.
 */
export function FilmStrip({ films, oneLine = false }: { films: ListedFilm[]; oneLine?: boolean }) {
  return (
    <ul className={`film-strip ${oneLine ? "film-strip-one-line" : ""}`}>
      {films.map((film) => (
        <FilmCard key={film.id} film={{ ...film, href: `/films/${film.id}` as Route }} sizes={stripSizes} />
      ))}
    </ul>
  );
}

const stripSizes = "(min-width: 640px) 180px, 40vw";

/** Every layer of the day's programme that has films, in the page's order. */
export function ProgrammeLayers({ layers }: { layers: FilmLayers }) {
  return (
    <>
      {layers.inCinemas && (
        <Layer id="in-cinemas" heading="In cinemas" more={{ href: "/films/showing" as Route, label: "Everything showing" }}>
          <FilmStrip films={layers.inCinemas} oneLine />
        </Layer>
      )}
      {layers.director && <DirectorOfTheDay director={layers.director} />}
      {layers.bill && <BillOfTheDay bill={layers.bill} />}
      {layers.anniversary && <YearsOn anniversary={layers.anniversary} />}
      {layers.place && <PlaceAndTime layer={layers.place} />}
    </>
  );
}

function DirectorOfTheDay({ director }: { director: DirectorLayer }) {
  const address = crewAddress(director.id, "director") as Route;
  const years = director.from === director.to ? String(director.from) : `${director.from} to ${director.to}`;
  return (
    <Layer
      id="director-of-the-day"
      eyebrow="Director of the day"
      heading={
        <Link href={address} className={linkClass}>
          {director.name}
        </Link>
      }
      why={director.every ? `every feature, ${years}` : `${director.films.length} features, ${years}`}
      more={director.every ? undefined : { href: address, label: "All films", name: `All films by ${director.name}` }}
    >
      <FilmStrip films={director.films} />
    </Layer>
  );
}

const YEARS_ON: Record<AnniversaryLayer["years"], string> = {
  25: "Twenty-five years on",
  50: "Fifty years on",
  75: "Seventy-five years on",
  100: "A hundred years on",
};

function YearsOn({ anniversary }: { anniversary: AnniversaryLayer }) {
  return (
    <Layer id="years-on" heading={YEARS_ON[anniversary.years]} why={String(anniversary.year)}>
      <FilmStrip films={anniversary.films} oneLine />
    </Layer>
  );
}

function PlaceAndTime({ layer: { place, films } }: { layer: PlaceLayer }) {
  const from = `${place.the ? "the " : ""}${place.filterName ?? place.name}`;
  return (
    <Layer
      id="place-and-time"
      heading={`${place.the ? "The " : ""}${place.name}, ${place.from} to ${place.to}`}
      more={{ href: filmsAddress({ country: place.code }) as Route, label: `More from ${from}` }}
    >
      <FilmStrip films={films} oneLine />
    </Layer>
  );
}

/** The double bill: the two posters side by side, the line that links them, and each film's director and year. */
function BillOfTheDay({ bill }: { bill: BillLayer }) {
  return (
    <section
      aria-labelledby="double-bill-of-the-day"
      className="mt-[34px] grid-cols-[repeat(auto-fill,minmax(136px,1fr))] items-center gap-x-3.5 border-y border-line py-[22px] sm:mt-11 sm:grid sm:py-[26px]"
    >
      <ul className="col-span-2 grid grid-cols-2 gap-3.5">
        {bill.films.map((film) => (
          <li key={film.id}>
            <Poster
              title={film.title}
              year={film.year}
              src={film.poster}
              color={film.accent}
              href={`/films/${film.id}` as Route}
              sizes="(min-width: 640px) 180px, 45vw"
            />
          </li>
        ))}
      </ul>
      <div className="col-[3/-1] pt-[18px] sm:pt-0 sm:pl-[26px]">
        <h2 id="double-bill-of-the-day" className="text-sm font-medium text-soft">
          Double bill of the day
        </h2>
        <p className="mt-1.5 mb-4 max-w-[20ch] font-read text-[26px] leading-[1.2] tracking-[-0.01em] text-balance sm:text-[30px]">
          {bill.line}
        </p>
        <dl className="grid gap-2">
          {bill.films.map((film) => (
            <BillLine key={film.id} film={film} />
          ))}
        </dl>
        {bill.minutes > 0 && <p className="mt-4 text-sm text-soft tabular-nums">{formatRuntime(bill.minutes)}</p>}
      </div>
    </section>
  );
}

function BillLine({ film }: { film: BillFilm }) {
  return (
    <div>
      <dt className="font-read text-[17px] leading-[1.45] italic">{film.title}</dt>
      <dd className="text-[15px] leading-[1.45] text-soft tabular-nums">{[film.director, film.year].filter(Boolean).join(", ")}</dd>
    </div>
  );
}

/** The films the signed-in person saved to watch, newest first. Only they are ever shown their own. */
export function WantToWatchLayer({ films }: { films: SavedFilm[] }) {
  const shown = films.slice(0, FILMS_ROW_SIZE);
  return (
    <Layer id="want-to-watch" heading="Want to watch" why={films.length > shown.length ? formatFilmCount(films.length) : undefined}>
      <ul className="film-strip film-strip-one-line">
        {shown.map((film) => (
          <FilmCard
            key={film.filmId}
            film={{ ...film, id: film.filmId, href: film.inCatalogue ? (`/films/${film.filmId}` as Route) : undefined }}
            sizes={stripSizes}
          />
        ))}
      </ul>
    </Layer>
  );
}
