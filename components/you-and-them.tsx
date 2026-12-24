import type { Route } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { FilmCard } from "@/components/film-card";
import { Poster } from "@/components/poster";
import { quietAction, SectionHead, sectionClass } from "@/components/profile-parts";
import { Stars } from "@/components/star-rating";
import { WantToWatchLine } from "@/components/want-to-watch-line";
import { figure } from "@/lib/card/words";
import { SHARED_FEW_FILMS } from "@/lib/config";
import { formatCount, formatFilmCount } from "@/lib/format";
import { personSharedAddress, type LovedFilm, type SharedAnswer, type SharedFilm } from "@/lib/people/shown";

type YouAndThemProps = {
  username: string;
  /** The name the headings use for them. */
  name: string;
  shared: SharedAnswer;
  /** Every film both rated, when they are few enough to list (SHARED_FEW_FILMS). */
  few: SharedFilm[] | null;
};

const subheadClass = "mb-3 text-sm text-soft not-first:mt-[26px]";

/** Stars take the film's own color, when we know it. */
const accentOf = (film: { accent?: string }) => (film.accent ? ({ "--accent": film.accent } as CSSProperties) : undefined);

/**
 * "You and <name>", first on someone else's profile: what the reader and they both rated, drawn for the reader
 * alone. A shelf of films both loved with the two ratings under each, a shelf of films they loved that the
 * reader has not logged, each with Want to watch, and the films the two are furthest apart on. With only a few
 * films in common those are listed as rows instead. There is no percentage and no score: only films.
 *
 * With nothing to show it draws nothing.
 */
export function YouAndThem({ username, name, shared, few }: YouAndThemProps) {
  if (shared.total === 0 && shared.newToYou.length === 0) return null;
  const listed = few !== null && shared.total <= SHARED_FEW_FILMS;

  return (
    // film-layer is the Films page's row of posters, so the posters are the same size as "Recently watched" under it.
    <section aria-labelledby="you-and-them" className={`film-layer ${sectionClass}`}>
      <SectionHead id="you-and-them" title={`You and ${name}`} note={shared.total === 0 ? "Nothing you’ve both rated" : `${formatFilmCount(shared.total)} you’ve both rated`}>
        {!listed && shared.total > 0 && (
          <Link href={personSharedAddress(username)} className={quietAction}>
            All {formatCount(shared.total)}
          </Link>
        )}
      </SectionHead>
      <div className="border-y border-line pt-[18px] pb-[22px]">
        {listed && few.length > 0 && <SharedRows films={few} name={name} className="-mt-2.5 mb-3" />}

        {!listed && shared.bothLoved.length > 0 && (
          <>
            <h3 className={subheadClass}>Both loved</h3>
            <ul className="film-strip film-strip-small film-strip-one-line">
              {shared.bothLoved.map(({ film, yours, theirs }) => (
                <FilmCard key={film.filmId} film={{ ...film, id: film.filmId, href: `/films/${film.filmId}` as Route }} sizes="(min-width: 640px) 180px, 32vw">
                  <dl className="mt-0.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 text-sm text-soft" style={accentOf(film)}>
                    <dt>You</dt>
                    <dd>
                      <Stars rating={yours} />
                    </dd>
                    <dt className="truncate">{name}</dt>
                    <dd>
                      <Stars rating={theirs} />
                    </dd>
                  </dl>
                </FilmCard>
              ))}
            </ul>
          </>
        )}

        {shared.newToYou.length > 0 && (
          <>
            <h3 className={subheadClass}>{name} loved, new to you</h3>
            <ul className="film-strip film-strip-small film-strip-one-line">
              {shared.newToYou.map((loved) => (
                <NewToYou key={loved.film.filmId} {...loved} />
              ))}
            </ul>
          </>
        )}

        {!listed && shared.disagree.length > 0 && (
          <>
            <h3 className={subheadClass}>You disagree on</h3>
            <SharedRows films={shared.disagree} name={name} className="-my-2.5" />
          </>
        )}
      </div>
    </section>
  );
}

/** A film they loved that the reader has not logged: their rating, and Want to watch. */
function NewToYou({ film, theirs }: LovedFilm) {
  return (
    <FilmCard film={{ ...film, id: film.filmId, href: `/films/${film.filmId}` as Route }} sizes="(min-width: 640px) 180px, 32vw">
      <p className="mt-0.5 text-sm text-soft" style={accentOf(film)}>
        <Stars rating={theirs} />
      </p>
      <WantToWatchLine film={{ filmId: film.filmId, tmdbId: film.tmdbId, title: film.title, inCatalogue: true, year: film.year, poster: film.poster, accent: film.accent }} />
    </FilmCard>
  );
}

/**
 * Films both rated, as compact rows: a small poster, the film, "Read review" when they wrote one the reader may
 * read, and the two ratings as figures. On the profile and on the screen of everything both rated.
 */
export function SharedRows({ films, name, className = "" }: { films: SharedFilm[]; name: string; className?: string }) {
  return (
    <ul className={className}>
      {films.map(({ film, yours, theirs, reviewId }) => (
        <li key={film.filmId} className="grid grid-cols-[28px_minmax(0,1fr)] items-center gap-x-3 border-t border-line py-2.5 first:border-t-0 min-[480px]:grid-cols-[28px_minmax(0,1fr)_auto]">
          <div className="max-[479px]:row-span-2">
            <Poster title={film.title} src={film.poster} color={film.accent} sizes="28px" decorative />
          </div>
          <p className="min-w-0 leading-snug wrap-anywhere">
            <Link href={`/films/${film.filmId}` as Route} className="rounded-xs hover:underline">
              {film.title}
            </Link>
            {film.year !== undefined && <span className="text-soft tabular-nums"> {film.year}</span>}
            {reviewId && (
              <Link href={`/reviews/${reviewId}` as Route} className={`${quietAction} ml-2.5`}>
                Read review<span className="sr-only"> of {film.title}</span>
              </Link>
            )}
          </p>
          <p className="text-sm whitespace-nowrap text-soft tabular-nums max-[479px]:col-start-2">
            You {figure(yours)}, {name} {figure(theirs)}
          </p>
        </li>
      ))}
    </ul>
  );
}
