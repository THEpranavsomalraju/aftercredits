import type { Route } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { Avatar } from "@/components/avatar";
import { pictureAddress } from "@/lib/profile/picture-wire";
import { FollowControl, FollowProblem } from "@/components/follows";
import { WatchRow } from "@/components/lately";
import { PersonName } from "@/components/person-name";
import { Poster } from "@/components/poster";
import { SectionHead, sectionClass } from "@/components/profile-parts";
import { Stars } from "@/components/star-rating";
import type { ThroughFilm, Watch } from "@/lib/people/shown";

/**
 * "Because you loved <film>": a film the reader rated at the top, and a few people they do not follow who
 * rated it highly too, each with their rating, the first line of their review when they published one, and a
 * Follow button. Who is here is decided on the server (lib/people/through-film.ts). Nobody is ranked.
 */
export function ThroughFilms({ groups }: { groups: ThroughFilm[] }) {
  return groups.map(({ film, people }) => {
    const filmPage = `/films/${film.filmId}` as Route;
    const headingId = `through-${film.filmId}`;
    return (
      <section
        key={film.filmId}
        aria-labelledby={headingId}
        className={`${sectionClass} grid grid-cols-[52px_minmax(0,1fr)] gap-x-3.5 border-t border-line pt-6 sm:grid-cols-[112px_minmax(0,1fr)] sm:gap-x-7 lg:first:border-t-0 lg:first:pt-0`}
        // Stars take the film's own color, when we know it.
        style={film.accent ? ({ "--accent": film.accent } as CSSProperties) : undefined}
      >
        <div>
          <Poster title={film.title} year={film.year} src={film.poster} color={film.accent} sizes="(min-width: 640px) 224px, 104px" href={filmPage} />
        </div>
        <div className="min-w-0">
          <h2 id={headingId} className="mb-2.5 leading-[1.3]">
            <span className="block text-sm text-soft">Because you loved</span>
            <span className="text-xl font-semibold tracking-[-0.01em] wrap-anywhere">
              <Link href={filmPage} className="rounded-xs hover:underline">
                {film.title}
              </Link>{" "}
              <span className="font-read text-[17px] font-normal text-soft tabular-nums">{film.year}</span>
            </span>
          </h2>
          <ul>
            {people.map((person) => (
              <li key={person.username} className="border-t border-line py-3.5">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 md:grid-cols-[200px_minmax(0,1fr)_auto]">
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar name={person.displayName} picture={pictureAddress(person.username, person.picture)} />
                    <div className="grid min-w-0 leading-snug">
                      <PersonName name={person.username} label={person.displayName} hasPage className="truncate font-semibold" />
                      <span className="text-sm">
                        <Stars rating={person.rating} />
                      </span>
                    </div>
                  </div>
                  {/* Review text is always drawn as text, never as HTML. A review marked as a spoiler sends no words. */}
                  <p className="font-read text-[17px] leading-normal text-soft empty:hidden max-md:col-span-2 max-md:row-start-2 md:empty:block">
                    {person.opening && person.reviewId && (
                      <Link href={`/reviews/${person.reviewId}` as Route} className="line-clamp-2 rounded-xs transition-colors duration-150 ease-out wrap-anywhere hover:text-ink">
                        <span className="sr-only">Read what {person.displayName} wrote: </span>
                        {person.opening}
                      </Link>
                    )}
                  </p>
                  <FollowControl person={person} following={false} className="w-[108px] px-0" />
                </div>
                <FollowProblem username={person.username} className="mt-1.5" />
              </li>
            ))}
          </ul>
        </div>
      </section>
    );
  });
}

/**
 * "Written this week": reviews anyone published of a film they watched in the last few days, newest first, one
 * a person, each with a Follow button. Only for a reader who follows nobody. With none it draws nothing.
 */
export function WrittenThisWeek({ watches }: { watches: Watch[] }) {
  if (watches.length === 0) return null;
  return (
    <section aria-labelledby="written-this-week" className={sectionClass}>
      <SectionHead id="written-this-week" title="Written this week" />
      <ul className="border-t border-line">
        {watches.map((watch) => (
          <WatchRow key={watch.id} watch={watch} real>
            <div className="grid justify-items-end gap-1.5">
              <FollowControl person={watch.by} following={false} className="w-[108px] px-0" />
              <FollowProblem username={watch.by.username} className="max-w-[24ch] text-right" />
            </div>
          </WatchRow>
        ))}
      </ul>
    </section>
  );
}
