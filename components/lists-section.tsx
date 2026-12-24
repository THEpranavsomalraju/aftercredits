"use client";

import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/button";
import { ListWindow } from "@/components/list-window";
import { ListsNotSaved } from "@/components/lists-not-saved";
import { Poster } from "@/components/poster";
import { quietAction, quietLink, SectionHead, sectionClass } from "@/components/profile-parts";
import { LIST_STACK_POSTERS, LISTS_MAX, PROFILE_LISTS_SHOWN, PROFILE_LISTS_SHOWN_PHONE } from "@/lib/config";
import { formatCount, formatFilmCount } from "@/lib/format";
import { hasEveryList, type FilmList } from "@/lib/lists/model";
import { useLists } from "@/lib/lists/use-lists";
import { personListAddress } from "@/lib/people/shown";

/**
 * The person's own lists, on their profile. Each is one row: a small stack of
 * its first posters, its name and how many films it holds. The row opens the list.
 */
export function ListsSection() {
  const { lists, ready, failed, retry } = useLists();
  const [making, setMaking] = useState(false);
  // Counts how many times the window has been opened. Each opening starts with empty fields.
  const [opening, setOpening] = useState(0);

  return (
    <section aria-labelledby="lists" className={sectionClass}>
      <SectionHead id="lists" title="Lists" note={ready && lists.length > 1 ? formatCount(lists.length) : undefined}>
        {/* The lists are read in the browser, so until then there is nothing to add to. */}
        {ready && (
          <button
            type="button"
            disabled={hasEveryList(lists)}
            onClick={() => {
              setOpening(opening + 1);
              setMaking(true);
            }}
            className={quietAction}
          >
            New list
          </button>
        )}
      </SectionHead>

      {/* While the window is open the reason stands in it, by its button. */}
      {!making && <ListsNotSaved className="mb-3" />}

      {failed ? (
        <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-soft">Your lists didn’t load.</p>
          <Button variant="quiet" onClick={retry}>
            Try again
          </Button>
        </div>
      ) : (
        !ready && (
          // The first row's height, so the page under it moves as little as it can when the lists arrive.
          <div aria-busy="true" aria-label="Loading your lists" className="h-[84px] rounded-button bg-raised" />
        )
      )}

      {ready && lists.length === 0 && <p className="max-w-[52ch] text-soft">No lists yet</p>}

      {ready && <ListRows lists={lists} />}

      {ready && hasEveryList(lists) && (
        <p className="mt-3 text-sm text-soft">That’s all {formatCount(LISTS_MAX)}. Delete one to start another.</p>
      )}

      {opening > 0 && <ListWindow key={opening} open={making} onClose={() => setMaking(false)} />}
    </section>
  );
}

/** What a row needs of a list: a person's own, or one someone else lets others read. */
export type ListShown = Pick<FilmList, "id" | "name" | "ranked"> & {
  entries: { film: { filmId: string; title: string; poster?: string; accent?: string } }[];
};

/**
 * The rows of lists, for a person's own profile and for someone else's (/@username). The first few show, and
 * "Show all" opens the rest. `by` is the username of the person whose lists these are, when they are not the
 * reader's own: a row then opens the list's screen under their profile (/@username/lists/<id>).
 */
export function ListRows({ lists, by }: { lists: ListShown[]; by?: string }) {
  // A profile shows the first few lists. The rest wait behind "Show all".
  const [showingAll, setShowingAll] = useState(false);
  if (lists.length === 0) return null;

  return (
    <>
      <ul id="lists-list" className="grid gap-x-8 border-t border-line min-[720px]:grid-cols-2">
        {lists.map((list, at) => (
          // The first few show. A phone shows fewer.
          <ListRow
            key={list.id}
            list={list}
            href={by === undefined ? (`/lists/${list.id}` as Route) : personListAddress(by, list.id)}
            className={showingAll || at < PROFILE_LISTS_SHOWN_PHONE ? "" : at < PROFILE_LISTS_SHOWN ? "max-sm:hidden" : "hidden"}
          />
        ))}
      </ul>

      {lists.length > PROFILE_LISTS_SHOWN_PHONE && (
        <button
          type="button"
          aria-expanded={showingAll}
          aria-controls="lists-list"
          onClick={() => setShowingAll(!showingAll)}
          // A wide screen shows more to begin with, so it needs the button only past that many.
          className={`${quietLink} mt-4 ${lists.length > PROFILE_LISTS_SHOWN ? "" : "sm:hidden"}`}
        >
          {showingAll ? "Show fewer" : `Show all ${formatCount(lists.length)}`}
        </button>
      )}
    </>
  );
}

/** One list. The whole row is the link. */
function ListRow({ list, className, href }: { list: ListShown; className: string; href: Route }) {
  const first = list.entries.slice(0, LIST_STACK_POSTERS);

  return (
    <li className={`border-b border-line ${className}`}>
      <Link href={href} className="group flex min-h-[84px] items-center gap-4 rounded-xs py-3">
        <PosterStack list={list} />
        <span className="min-w-0">
          <span className="block leading-snug font-semibold [overflow-wrap:anywhere] group-hover:underline">{list.name}</span>
          <span className="block text-sm text-soft tabular-nums">
            {first.length === 0 ? "No films yet" : formatFilmCount(list.entries.length)}
            {list.ranked && ", ranked"}
          </span>
        </span>
      </Link>
    </li>
  );
}

/**
 * A list's first few posters, each tucked half under the one before it. The
 * stack is always as wide as a full one, so the names beside the stacks line up.
 */
function PosterStack({ list }: { list: ListShown }) {
  const first = list.entries.slice(0, LIST_STACK_POSTERS);

  return (
    <span
      aria-hidden="true"
      className="flex shrink-0"
      // One poster, plus half a poster for each one after it.
      style={{ width: 40 + (LIST_STACK_POSTERS - 1) * 20 }}
    >
      {first.length === 0 && <span className="block aspect-[2/3] w-10 rounded-poster border border-dashed border-line" />}
      {first.map(({ film }, index) => (
        <span
          key={film.filmId}
          // The earliest film lies on top. The ring in the page color parts each poster from the one under it.
          className="relative block w-10 shrink-0 rounded-poster ring-2 ring-bg not-first:-ml-5"
          style={{ zIndex: first.length - index }}
        >
          <Poster title={film.title} src={film.poster} color={film.accent} sizes="40px" decorative />
        </span>
      ))}
    </span>
  );
}
