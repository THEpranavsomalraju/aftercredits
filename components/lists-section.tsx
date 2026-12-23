"use client";

import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/button";
import { ListWindow } from "@/components/list-window";
import { ListsNotSaved } from "@/components/lists-not-saved";
import { Poster } from "@/components/poster";
import { LIST_STACK_POSTERS, LISTS_MAX } from "@/lib/config";
import { formatCount, formatFilmCount } from "@/lib/format";
import { hasEveryList, type FilmList } from "@/lib/lists/model";
import { useLists } from "@/lib/lists/use-lists";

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
    <section aria-labelledby="lists" className="mt-10">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h2 id="lists" className="text-xl leading-tight font-semibold">
            Lists
          </h2>
          {ready && lists.length > 0 && <p className="text-sm text-soft tabular-nums">{formatCount(lists.length)}</p>}
        </div>
        {/* The lists are read in the browser, so until then there is nothing to add to. */}
        {ready && (
          <Button
            variant="quiet"
            disabled={hasEveryList(lists)}
            onClick={() => {
              setOpening(opening + 1);
              setMaking(true);
            }}
          >
            New list
          </Button>
        )}
      </div>

      {/* While the window is open the reason stands in it, by its button. */}
      {!making && <ListsNotSaved className="mt-2" />}

      {failed ? (
        <div role="alert" className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-soft">Your lists didn’t load.</p>
          <Button variant="quiet" onClick={retry}>
            Try again
          </Button>
        </div>
      ) : (
        !ready && (
          // The first row's height, so the page under it moves as little as it can when the lists arrive.
          <div aria-busy="true" aria-label="Loading your lists" className="mt-3 h-[84px] rounded-button bg-raised" />
        )
      )}

      {ready && lists.length === 0 && (
        <p className="mt-2 max-w-[52ch] text-soft">No lists yet</p>
      )}

      {ready && lists.length > 0 && (
        <ul className="mt-3 grid gap-x-8 border-t border-line min-[720px]:grid-cols-2">
          {lists.map((list) => (
            <ListRow key={list.id} list={list} />
          ))}
        </ul>
      )}

      {ready && hasEveryList(lists) && (
        <p className="mt-3 text-sm text-soft">That’s all {formatCount(LISTS_MAX)}. Delete one to start another.</p>
      )}

      {opening > 0 && <ListWindow key={opening} open={making} onClose={() => setMaking(false)} />}
    </section>
  );
}

/** One list. The whole row is the link. */
function ListRow({ list }: { list: FilmList }) {
  const first = list.entries.slice(0, LIST_STACK_POSTERS);

  return (
    <li className="border-b border-line">
      <Link
        href={`/lists/${list.id}` as Route}
        className="group flex min-h-[84px] items-center gap-4 rounded-xs py-3"
      >
        <PosterStack list={list} />
        <span className="min-w-0">
          <span className="block leading-snug font-semibold [overflow-wrap:anywhere] group-hover:underline">
            {list.name}
          </span>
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
function PosterStack({ list }: { list: FilmList }) {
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
