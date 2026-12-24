import type { Route } from "next";
import Link from "next/link";
import { Poster } from "@/components/poster";
import { ScreenTitle } from "@/components/profile-parts";
import { formatFilmCount } from "@/lib/format";
import type { PublicList } from "@/lib/lists/wire";

/**
 * One of another person's lists, as they let others read it: its name, what they wrote about it, and its films
 * in their order, numbered when the list is ranked. Each film opens its page, and a note they wrote beside a
 * film is drawn as text. Nothing here can be changed: it is theirs. `linked` is false on the public page a
 * signed-out visitor gets, where a film's page cannot be opened: the titles are then text.
 */
export function PersonList({ list, linked = true }: { list: PublicList; linked?: boolean }) {
  const count = list.entries.length;
  const Films = list.ranked ? "ol" : "ul";

  return (
    <section aria-labelledby="person-list" className="mt-4">
      <ScreenTitle id="person-list">
        <span className="[overflow-wrap:anywhere]">{list.name}</span>
      </ScreenTitle>
      {list.description && <p className="mt-2.5 max-w-[62ch] text-[17px] text-pretty whitespace-pre-line [overflow-wrap:anywhere]">{list.description}</p>}
      <p className="mt-2 text-soft tabular-nums">
        {count === 0 ? "No films yet" : formatFilmCount(count)}
        {list.ranked && ", ranked"}
      </p>

      {count > 0 && (
        <Films className="mt-5 border-t border-line">
          {list.entries.map(({ film, note }, at) => (
            <li
              key={film.filmId}
              className={`grid items-center gap-x-4 border-b border-line py-3 sm:gap-x-5 ${list.ranked ? "grid-cols-[2ch_44px_minmax(0,1fr)]" : "grid-cols-[44px_minmax(0,1fr)]"}`}
            >
              {list.ranked && (
                <span aria-hidden="true" className="text-right text-sm text-soft tabular-nums">
                  {at + 1}
                </span>
              )}
              <Poster title={film.title} src={film.poster} color={film.accent} sizes="44px" decorative />
              <div className="min-w-0">
                <p className="leading-snug font-semibold wrap-anywhere">
                  {linked && film.inCatalogue ? (
                    <Link href={`/films/${film.filmId}` as Route} className="rounded-xs hover:underline">
                      {film.title}
                    </Link>
                  ) : (
                    film.title
                  )}
                  {film.year !== undefined && <span className="font-normal text-soft tabular-nums"> {film.year}</span>}
                </p>
                {/* What they typed is drawn as text. */}
                {note && <p className="mt-0.5 max-w-[62ch] text-sm whitespace-pre-line text-soft wrap-anywhere">{note}</p>}
              </div>
            </li>
          ))}
        </Films>
      )}
    </section>
  );
}
