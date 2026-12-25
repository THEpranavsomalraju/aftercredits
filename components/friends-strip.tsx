import type { Route } from "next";
import type { CSSProperties } from "react";
import { FilmCard } from "@/components/film-card";
import { PersonName } from "@/components/person-name";
import { Stars } from "@/components/star-rating";
import { formatDay } from "@/lib/format";
import type { Watch } from "@/lib/people/shown";

type FriendsStripProps = {
  /** The newest watches of the people the reader follows, newest first. */
  watches: Watch[];
  /** True when the people have pages to open. The demo's made-up people have none. */
  real: boolean;
};

/**
 * The home page's short row of what the people a reader follows watched last: the poster, the film, their
 * rating and the day, and who it was. The whole of it, by day, is "Lately" on the People page.
 * A one-line row draws only the posters that fit across the page (film-strip-one-line in app/globals.css).
 */
export function FriendsStrip({ watches, real }: FriendsStripProps) {
  return (
    <div className="film-layer">
      <ul className="film-strip film-strip-small film-strip-one-line">
        {watches.map((watch) => (
          <FilmCard
            key={watch.id}
            film={{ id: watch.id, title: watch.film.title, year: watch.film.year, poster: watch.film.poster, accent: watch.film.accent, href: `/films/${watch.film.filmId}` as Route }}
            sizes="(min-width: 640px) 180px, 32vw"
          >
            <p
              // On a phone the posters are too narrow for the stars and the day on one line, so the day goes under.
              className="mt-0.5 flex items-center justify-between gap-2 text-sm text-soft max-sm:flex-col max-sm:items-start max-sm:gap-0"
              // Stars take the film's own color, when we know it.
              style={watch.film.accent ? ({ "--accent": watch.film.accent } as CSSProperties) : undefined}
            >
              {watch.rating !== undefined ? <Stars rating={watch.rating} /> : <span className="truncate">{watch.didNotFinish ? "Did not finish" : "Not rated"}</span>}
              {watch.watchedOn && (
                <time dateTime={watch.watchedOn} className="whitespace-nowrap tabular-nums">
                  {formatDay(watch.watchedOn)}
                </time>
              )}
            </p>
            <p className="mt-0.5 truncate text-sm">
              <PersonName name={real ? watch.by.username : watch.by.displayName} label={watch.by.displayName} hasPage={real} />
            </p>
          </FilmCard>
        ))}
      </ul>
    </div>
  );
}
