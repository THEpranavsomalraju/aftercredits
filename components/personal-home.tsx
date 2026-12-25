import type { Route } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DoubleBillLayout } from "@/components/double-bill";
import { FilmStrip, Layer } from "@/components/film-layers";
import { FriendsStrip } from "@/components/friends-strip";
import { HomeCarousel } from "@/components/home-carousel";
import { carouselWordsClass } from "@/components/home-carousel-room";
import { HomeReviews } from "@/components/home-reviews";
import { Poster } from "@/components/poster";
import { quietLink, sentenceLink } from "@/components/profile-parts";
import { ReviewPreview } from "@/components/review-preview";
import { Stars } from "@/components/star-rating";
import { PERSONAL_ROW_SIZE, TMDB_POSTER_SIZE } from "@/lib/config";
import { crewAddress } from "@/lib/films/crew";
import { thisMoment } from "@/lib/films/layers";
import { formatRuntime } from "@/lib/format";
import { getFollowedOnHome, getHomeCarousel, getPersonalLayers, getWrittenLately, type PersonalLayer } from "@/lib/home/personal-source";
import { filmKeyOf } from "@/lib/logs/mine";
import type { ReviewWithFilm } from "@/lib/reviews/saved";
import { toShownReview } from "@/lib/reviews/shown";
import { tmdbImageUrl } from "@/lib/tmdb/client";

// A person's own home page (#345), for a person who has logged enough films: the carousel, which is the same
// for everyone, and under it layers drawn from their own log, each with a line that says what it is drawn from.
// It is laid out as the Films page is (components/film-layers.tsx), and it is not a feed.
//
// THE ORDER NEVER CHANGES, and a layer that cannot be drawn truly is left out with nothing in its place:
// the carousel; what the people they follow watched, and wrote, once they follow someone; the layers from their
// log (LAYER_ORDER in lib/home/personal.ts); reviews written lately, once there are some; and one quiet line.
//
// Nothing here is a score: no predicted rating, no match, and no Everyone score on a poster.
// Everything on it is read for the person who is signed in, by the id the sign-in gave, and nobody else is sent it.

const bandClass = "mt-[34px] border-y border-line py-[22px] sm:mt-11 sm:py-[26px]";
const headingClass = "text-xl leading-[1.3] font-semibold tracking-[-0.01em]";

type PersonalHomeProps = {
  /** The person the page is for: the id the sign-in gave. */
  userId: string;
  /** True when they follow someone, and what those people watched and wrote is on the page. */
  follows: boolean;
};

export function PersonalHome({ userId, follows }: PersonalHomeProps) {
  return (
    <main className="pb-16">
      <h1 className="sr-only">Home</h1>
      {/* The carousel comes first, and the layers only ever arrive under it, so nothing above a layer moves. */}
      <Suspense fallback={<PersonalLoading />}>
        <Carousel />
        <div className="mx-auto w-full max-w-[1120px] px-4">
          <Suspense fallback={<LayersLoading />}>
            <Layers userId={userId} follows={follows} />
          </Suspense>
        </div>
      </Suspense>
    </main>
  );
}

async function Carousel() {
  const carousel = await getHomeCarousel(await thisMoment());
  return carousel && <HomeCarousel carousel={carousel} />;
}

async function Layers({ userId, follows }: PersonalHomeProps) {
  const [moment, followed] = await Promise.all([thisMoment(), follows ? getFollowedOnHome(userId) : null]);
  const watches = followed?.watches ?? [];
  const theirReviews = followed?.reviews ?? [];
  const [layers, lately] = await Promise.all([
    // A film the people they follow watched is on the page already, so no layer under it shows it again.
    getPersonalLayers(userId, moment, watches.map((watch) => filmKeyOf(watch.film))),
    getWrittenLately(userId, theirReviews.map(({ review }) => review.id)),
  ]);

  return (
    <>
      {watches.length > 0 && (
        <Layer id="followed-watched" heading="Watched by people you follow" more={{ href: "/people", label: "Everything they logged" }}>
          {/* Stars on this page all take the page's colour, so no card is given its film's own (see Reviews below). */}
          <FriendsStrip watches={watches.map((watch) => ({ ...watch, film: { ...watch.film, accent: undefined } }))} real />
        </Layer>
      )}
      {theirReviews.length > 0 && (
        <Layer id="followed-wrote" heading="What they wrote">
          <Reviews reviews={theirReviews} columns="two" />
        </Layer>
      )}

      {layers.map((layer) => (
        <PersonalLayerShown key={layer.kind} layer={layer} />
      ))}

      {lately.length > 0 && (
        <Layer id="written-lately" heading="Written lately" why="across Halation">
          <Reviews reviews={lately} columns="three" />
        </Layer>
      )}

      <footer className="mt-12 border-t border-line pt-[22px] text-soft">
        {!follows && (
          <p>
            Once you follow someone, what they watch is here too.{" "}
            <Link href="/people" className={sentenceLink}>
              Find people
            </Link>
          </p>
        )}
        <p className={follows ? "" : "mt-3"}>
          <Link href="/seen" className={quietLink}>
            Seen any of these?
          </Link>
        </p>
      </footer>
    </>
  );
}

function PersonalLayerShown({ layer }: { layer: PersonalLayer }) {
  if (layer.kind === "bill") return <HalfSeenBill bill={layer} />;
  if (layer.kind === "one-left") return <OneLeft layer={layer} />;

  const id = `layer-${layer.kind}`;
  const more =
    layer.kind === "want"
      ? layer.total > layer.films.length
        ? { href: "/profile/want-to-watch" as Route, label: "All films", name: "All films you want to watch" }
        : undefined
      : layer.person && layer.total > layer.films.length
        ? {
            href: crewAddress(layer.person.id, layer.kind === "director" ? "director" : "cinematography") as Route,
            label: "All films",
            name: layer.kind === "director" ? `All films by ${layer.person.name}` : `All films shot by ${layer.person.name}`,
          }
        : undefined;
  return (
    <Layer id={id} heading={layer.heading} why={layer.why} more={more}>
      <FilmStrip films={layer.films} oneLine />
    </Layer>
  );
}

/** A double bill the person has seen one half of. The layout is the Films page's own (components/double-bill.tsx). */
function HalfSeenBill({ bill }: { bill: Extract<PersonalLayer, { kind: "bill" }> }) {
  const [first, second] = bill.pair.map((film, at) => ({
    ...film,
    href: `/films/${film.id}` as Route,
    ...(at === bill.seen && {
      note: (
        <>
          You gave it <Stars rating={bill.rating} />
        </>
      ),
    }),
  }));
  return (
    <section aria-labelledby="layer-bill" className={bandClass}>
      <DoubleBillLayout
        films={[first, second]}
        line={bill.line}
        minutes={bill.minutes}
        lead={
          <h2 id="layer-bill" className="text-sm font-medium text-soft">
            A double bill you’ve half seen
          </h2>
        }
      />
    </section>
  );
}

/** The one feature of a director the person has not logged: its poster, and beside it why it is here. */
function OneLeft({ layer }: { layer: Extract<PersonalLayer, { kind: "one-left" }> }) {
  const [film] = layer.films;
  return (
    <section aria-labelledby="layer-one-left" className={bandClass}>
      <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-[18px] sm:grid-cols-[136px_minmax(0,1fr)] sm:gap-10">
        <Poster title={film.title} year={film.year} src={film.poster} color={film.accent} href={`/films/${film.id}` as Route} sizes="(min-width: 640px) 136px, 96px" />
        <div className="min-w-0">
          <h2 id="layer-one-left" className={headingClass}>
            <Link href={crewAddress(layer.person.id, "director") as Route} className="tap-room rounded-xs transition-colors duration-150 ease-out hover:underline hover:underline-offset-4">
              {layer.heading}
            </Link>
          </h2>
          <p className="mt-1 max-w-[38ch] font-read text-[19px] leading-[1.35] italic wrap-anywhere sm:text-[22px]">{film.title}</p>
          <p className="mt-1 font-read text-[17px] leading-[1.3] text-soft">{layer.why}</p>
          <p className="mt-1.5 text-[15px] text-soft tabular-nums">{[film.year, layer.runtime > 0 && formatRuntime(layer.runtime)].filter(Boolean).join(", ")}</p>
        </div>
      </div>
    </section>
  );
}

/**
 * Reviews, each as text with its film and its writer (components/review-preview.tsx), side by side where there is room.
 *
 * A star is always the accent colour (--accent in app/globals.css), which on this page is the colour of the
 * film in the middle of the carousel (components/page-tint.tsx). A card may set the accent to its own film's
 * colour, as People does. Here no card does, so every star on the page is one colour.
 */
function Reviews({ reviews, columns }: { reviews: ReviewWithFilm[]; columns: "two" | "three" }) {
  return (
    <div className={`-mt-[22px] grid gap-x-10 ${columns === "three" ? "md:grid-cols-2 xl:grid-cols-3" : "md:grid-cols-2"}`}>
      <HomeReviews
        entries={reviews.map(({ review, film }) => ({
          id: review.id,
          author: review.author.username,
          preview: (
            <ReviewPreview
              review={toShownReview(review)}
              film={{
                id: review.filmId,
                title: film.title,
                ...(film.year !== null && { year: film.year }),
                ...(film.posterPath && { poster: tmdbImageUrl(film.posterPath, TMDB_POSTER_SIZE) }),
              }}
            />
          ),
        }))}
      />
    </div>
  );
}

/** Gray boxes where the carousel and the first layers will be, each the size of the real thing, so nothing jumps when it arrives. */
function PersonalLoading() {
  return (
    <div aria-busy="true" aria-label="Loading the home page">
      <div className="pt-5">
        <div className="mx-auto w-full max-w-[1120px] px-4">
          <div className="h-[26px] w-40 rounded-button bg-raised" />
        </div>
        {/* The stage's own starting height (components/lens-stage.tsx). */}
        <div className="mt-3 h-[462px] max-sm:h-[380px]" />
        <div className={carouselWordsClass} />
      </div>
      <div className="mx-auto w-full max-w-[1120px] px-4">
        <LayersLoading />
      </div>
    </div>
  );
}

function LayersLoading() {
  return (
    <div aria-busy="true" aria-label="Loading films">
      {[0, 1].map((row) => (
        <div key={row} className="film-layer mt-[34px] sm:mt-11">
          <div className="mb-3.5 h-[26px] w-56 max-w-[70%] rounded-button bg-raised" />
          <ul className="film-strip film-strip-one-line">
            {Array.from({ length: PERSONAL_ROW_SIZE }, (_, box) => (
              <li key={box}>
                <div className="aspect-[2/3] rounded-poster bg-raised" />
                <div className="mt-2 h-5" />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
