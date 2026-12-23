import Image from "next/image";
import type { CSSProperties } from "react";
import { Poster } from "@/components/poster";
import { Stars } from "@/components/star-rating";
import { RATING_MAX, TASTE_READ_MIN_VOTES, TASTE_READ_POSTERS, TMDB_VOTE_MAX } from "@/lib/config";
import { formatCount, formatScore } from "@/lib/format";
import {
  findSplits,
  posterRow,
  ratingSentences,
  readKey,
  splitPool,
  starsInWords,
  type ReadFilm,
  type Split,
} from "@/lib/import/taste";
import type { Found } from "@/lib/import/use-read-lookup";

/**
 * When each part of the read arrives, counted in steps of the reveal (see .read-in in app/globals.css).
 * The posters come first, one after another, then the lines under them, the way to keep the films, and the rest of the page.
 */
const STEPS = {
  splits: TASTE_READ_POSTERS + 2,
  sentences: TASTE_READ_POSTERS + 5,
  signIn: TASTE_READ_POSTERS + 8,
  rest: TASTE_READ_POSTERS + 11,
};

/** The style that sets when a part arrives: a poster by its place in the row, anything else by name. */
export function revealStep(step: number | keyof typeof STEPS): CSSProperties {
  return { "--step": typeof step === "number" ? step : STEPS[step] } as CSSProperties;
}

type TasteReadProps = {
  /** Every film in the file. */
  films: ReadFilm[];
  /** What the lookup found. Empty when TMDB could not be asked, and then only the sentences show. */
  found: Found;
};

/**
 * The short read of a person's taste: their highest rated films as posters, the two films
 * where they are furthest from the public average, and how they rate in a sentence or two.
 * Each part is left out when there is nothing true to put in it.
 */
export function TasteRead({ films, found }: TasteReadProps) {
  const row = posterRow(films, found);
  // With nothing in the row found, TMDB was not reachable, and a row of plain tiles would say nothing.
  const showRow = row.some((film) => found.has(readKey(film)));
  const sharedRating = row.length > 0 && row.every((film) => film.rating === row[0].rating) ? row[0].rating : null;
  const splits = findSplits(splitPool(films), found);
  const sentences = ratingSentences(films);

  return (
    <>
      {showRow && (
        <section aria-labelledby="read-posters" className="mt-7">
          <h2 id="read-posters" className="read-in flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xl leading-tight font-semibold" style={revealStep(0)}>
            {rowHeading(row)}
            {/* When every film in the row has the same rating, it is shown once here and not under each poster. */}
            {sharedRating !== null && (
              <span className="text-sm">
                <Stars rating={sharedRating} />
              </span>
            )}
          </h2>
          {/*
            A full row is wider than the words, so the posters are what the page is. A row with fewer
            films keeps the same poster size and stays in line with the words. A phone shows two full rows of three.
          */}
          <ul
            className={`poster-row mt-4 grid grid-cols-3 gap-x-2.5 gap-y-4 sm:grid-cols-4 lg:gap-x-3.5 ${
              row.length === TASTE_READ_POSTERS ? "poster-band lg:grid-cols-8" : "lg:grid-cols-[repeat(auto-fill,128px)]"
            }`}
          >
            {row.map((film, index) => (
              <li key={readKey(film)} className="read-in" style={revealStep(index)}>
                <Poster
                  title={film.title}
                  year={film.year ?? undefined}
                  src={found.get(readKey(film))?.poster}
                  sizes="(max-width: 640px) 30vw, 220px"
                />
                {film.rating !== null && sharedRating === null && (
                  <p className="mt-2 text-xs">
                    <Stars rating={film.rating} />
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(splits.above || splits.below) && (
        <section aria-labelledby="read-splits" className="read-in mt-10" style={revealStep("splits")}>
          <h2 id="read-splits" className="text-xl leading-tight font-semibold">
            Where you split from everyone
          </h2>
          <ul className="mt-4 grid gap-x-10 gap-y-7 sm:grid-cols-2">
            {splits.above && <SplitFilm split={splits.above} side="above" />}
            {splits.below && <SplitFilm split={splits.below} side="below" />}
          </ul>
          <p className="mt-5 max-w-[60ch] text-sm text-soft">
            The public average is TMDB&rsquo;s, which is out of {TMDB_VOTE_MAX} and shown here out of {RATING_MAX}. A film counts
            when it has at least {formatCount(TASTE_READ_MIN_VOTES)} votes there.
          </p>
        </section>
      )}

      {sentences.length > 0 && (
        <section aria-labelledby="read-rating" className="read-in mt-12" style={revealStep("sentences")}>
          <h2 id="read-rating" className="text-xl leading-tight font-semibold">
            How you rate
          </h2>
          <div className="mt-3 grid max-w-[60ch] gap-2 text-lg leading-snug">
            {sentences.map((sentence) => (
              <p key={sentence}>{sentence}</p>
            ))}
          </div>
        </section>
      )}

    </>
  );
}

/** The notice TMDB's terms ask for, with their logo beside it. It goes at the foot of a page that shows anything of theirs. */
export function TmdbNotice() {
  return (
    <p className="mt-12 flex max-w-[60ch] flex-wrap items-center gap-x-3 gap-y-2 text-sm text-soft">
      <Image src="/tmdb.svg" alt="TMDB" width={77} height={10} className="shrink-0" />
      <span>Posters and public averages come from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.</span>
    </p>
  );
}

/** What the row of posters is, said plainly. A person who rated nothing sees the films they watched last. */
function rowHeading(row: ReadFilm[]): string {
  if (row.some((film) => film.rating !== null)) return "Your highest rated";
  return row.some((film) => film.lastWatched !== "") ? "The films you watched last" : "Films from your file";
}

/** One film where the person and the public average are far apart, with both numbers. */
function SplitFilm({ split, side }: { split: Split; side: "above" | "below" }) {
  const { film, poster, average, gap } = split;
  return (
    <li className="grid grid-cols-[112px_minmax(0,1fr)] items-start gap-4 lg:grid-cols-[156px_minmax(0,1fr)] lg:gap-5">
      <Poster title={film.title} year={film.year ?? undefined} src={poster} sizes="(max-width: 1024px) 200px, 280px" decorative />
      <div>
        <h3 className="text-lg leading-snug font-semibold">
          {film.title}
          {film.year !== null && <span className="font-normal text-soft"> {film.year}</span>}
        </h3>
        {/* Each number stands over its name, so the two can be read down the side of the poster. */}
        <dl className="mt-3 grid gap-y-2.5 lg:mt-4 lg:gap-y-3.5">
          <div className="flex flex-col-reverse">
            <dt className="text-sm text-soft">You</dt>
            <dd className="flex items-baseline gap-2.5 text-2xl leading-tight font-bold tracking-tight tabular-nums">
              {/* The stars are read out as the rating, so the number beside them is only for the eye. */}
              <span aria-hidden="true">{formatScore(film.rating)}</span>
              <span className="text-base">
                <Stars rating={film.rating} />
              </span>
            </dd>
          </div>
          <div className="flex flex-col-reverse">
            <dt className="text-sm text-soft">Public average</dt>
            {/* Gray, like every figure made from other people's ratings. */}
            <dd className="text-2xl leading-tight font-bold tracking-tight text-everyone tabular-nums">{formatScore(average)}</dd>
          </div>
        </dl>
        <p className="mt-3 text-sm text-soft lg:mt-4">
          You are {starsInWords(gap)} {side} it.
        </p>
      </div>
    </li>
  );
}
