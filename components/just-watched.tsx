"use client";

import Link from "next/link";
import { useState, type CSSProperties } from "react";
import type { Route } from "next";
import { ReviewResponses } from "@/components/review-responses";
import { Avatar } from "@/components/avatar";
import { buttonClass } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { PersonName } from "@/components/person-name";
import { Poster } from "@/components/poster";
import { ReviewSeen } from "@/components/review-seen";
import { ReviewText } from "@/components/spoiler-cover";
import { Stars } from "@/components/star-rating";
import type { Person } from "@/lib/films/types";
import { openingWords } from "@/lib/reviews";
import type { FilmReview } from "@/lib/home/feed";

type JustWatchedProps = { entries: FilmReview[]; people: Person[] };

/**
 * The "Friends just watched" row on the home page. When a friend wrote a
 * review, its opening words sit under their rating, and clicking them opens
 * the whole review in a window.
 */
export function JustWatched({ entries, people }: JustWatchedProps) {
  const [open, setOpen] = useState<FilmReview | null>(null);
  // The last review opened stays in the window while it closes, so it does not go blank.
  const [shown, setShown] = useState<FilmReview | null>(null);
  const colorOf = (name: string) => people.find((person) => person.name === name)?.color;

  function show(entry: FilmReview) {
    setShown(entry);
    setOpen(entry);
  }

  return (
    <>
      <div className="grid auto-cols-[clamp(124px,17vw,168px)] grid-flow-col gap-3.5 overflow-x-auto px-0.5 pt-0.5 pb-3.5 [scrollbar-color:var(--line)_transparent] [scrollbar-width:thin]">
        {entries.map((entry) => {
          const { review, film } = entry;
          const wroteReview = review.text.trim().length > 0;

          return (
            // Stars take the film's own color.
            <div key={review.id} style={{ "--accent": film.accent } as CSSProperties}>
              <Poster title={film.title} year={film.year} src={film.poster} color={film.accent} sizes="(max-width: 640px) 40vw, 180px" href={`/films/${film.id}` as Route} />
              <p className="mt-2 flex items-center gap-2 overflow-hidden text-sm whitespace-nowrap">
                <Avatar name={review.author} color={colorOf(review.author)} size="small" />
                <PersonName name={review.author} hasPage={review.authorHasPage} className="truncate" />
              </p>
              <p className="mt-1 text-sm">
                <Stars rating={review.rating} />
              </p>
              {wroteReview && (
                <button
                  type="button"
                  onClick={() => show(entry)}
                  className="relative mt-1.5 block min-h-11 w-full cursor-pointer border-l-2 border-(--accent) pl-2 text-left text-soft transition-colors duration-150 ease-out hover:text-ink"
                >
                  {/* Read out before the words, which are also part of the button's name, so voice control can use what is on screen. */}
                  <span className="sr-only">
                    Read what {review.author} wrote about {film.title}:{" "}
                  </span>
                  {/* Review text is always rendered as text, never as HTML. One that is marked as a spoiler shows a short line instead. */}
                  <span className="line-clamp-2 font-read text-sm leading-snug [overflow-wrap:anywhere]">{openingWords(review)}</span>
                </button>
              )}
            </div>
          );
        })}
      </div>

      <Dialog
        open={open !== null}
        onClose={() => setOpen(null)}
        title={shown ? `${shown.review.author} on ${shown.film.title}` : "Review"}
      >
        {shown && <ReviewWindow key={shown.review.id} entry={shown} authorColor={colorOf(shown.review.author)} />}
      </Dialog>
    </>
  );
}

/** What the window shows: the film, who wrote the review, and every word. */
function ReviewWindow({ entry, authorColor }: { entry: FilmReview; authorColor?: string }) {
  const { review, film } = entry;

  return (
    <div style={{ "--accent": film.accent } as CSSProperties}>
      <div className="mt-2 grid grid-cols-[64px_minmax(0,1fr)] items-center gap-x-4">
        <Poster title={film.title} src={film.poster} color={film.accent} sizes="64px" decorative />
        <div>
          <p className="flex items-center gap-2 font-semibold">
            <Avatar name={review.author} color={authorColor} size="small" />
            <PersonName name={review.author} hasPage={review.authorHasPage} />
          </p>
          <p className="mt-1.5 text-lg">
            <Stars rating={review.rating} />
          </p>
          <p className="mt-1 text-sm text-soft">
            {film.year}, directed by {film.director}
          </p>
        </div>
      </div>

      <ReviewSeen review={review} className="mt-4" />

      {/* Line breaks the writer typed are kept. */}
      <ReviewText
        review={review}
        className="mt-2 font-read text-[18px] leading-[1.65] text-pretty whitespace-pre-line [overflow-wrap:anywhere]"
        coverClassName="mt-3"
        after={<ReviewResponses review={review} className="mt-2" />}
      />

      <div className="mt-3 flex justify-end border-t border-line pt-4">
        <span className="flex flex-wrap gap-2">
          <Link href={`/reviews/${review.id}` as Route} className={buttonClass("quiet")}>
            Read review
          </Link>
          <Link href={`/films/${film.id}` as Route} className={buttonClass("white")}>
            Go to film
          </Link>
        </span>
      </div>
    </div>
  );
}
