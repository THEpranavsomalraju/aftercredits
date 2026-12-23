import type { Metadata, Route } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { Suspense, type CSSProperties } from "react";
import { AddToListButton } from "@/components/add-to-list";
import { Backdrop } from "@/components/backdrop";
import { CrewNames } from "@/components/crew-names";
import { StillAcross, StillFrame, StillDuotone, stillAcrossHeight } from "@/components/film-still";
import { FilmReviews } from "@/components/film-reviews";
import { getSaidAboutMine } from "@/lib/appreciations/source";
import { FilmSections } from "@/components/film-sections";
import { CoveredScore } from "@/components/hide-scores";
import { Lean } from "@/components/lean";
import { LogFilmButton } from "@/components/log-film";
import { MyLogsOnFilm } from "@/components/my-logs-on-film";
import { PageTint } from "@/components/page-tint";
import { FavouriteButton } from "@/components/favourite-button";
import { PairedWithLine, PairThisFilmButton } from "@/components/pair-this-film";
import { Poster } from "@/components/poster";
import { WantToWatchButton } from "@/components/want-to-watch-button";
import { Runtime } from "@/components/runtime";
import { YourTaste } from "@/components/your-taste";
import { usualRatingOf } from "@/lib/calls/guess";
import { ScoreBreakdownButton } from "@/components/score-breakdown";
import { creditRows } from "@/lib/films/credits";
import { getFilmAwards } from "@/lib/awards/film";
import { recognition, wikidataSentence, type Recognition } from "@/lib/films/recognition";
import { getMoreLikeThis } from "@/lib/films/more-like-this";
import { getFilm, getFilmPage } from "@/lib/films/source";
import { getFilmStill } from "@/lib/films/still";
import type { Film } from "@/lib/films/types";
import { toPickedFilm } from "@/lib/logs/log";
import { logsOfFilm } from "@/lib/logs/mine";
import { getStandInLogs } from "@/lib/logs/source";
import { filmToSave } from "@/lib/saved/model";
import { everyonePlace } from "@/lib/scores/everyone";
import { getScoreBreakdown } from "@/lib/scores/source";

export async function generateMetadata({ params }: PageProps<"/films/[id]">): Promise<Metadata> {
  const film = await getFilm((await params).id);
  return { title: film ? `${film.title} (${film.year})` : "Film not found" };
}

// The film page: what the film is, what people scored it, and what they wrote.
export default function FilmPage({ params, searchParams }: PageProps<"/films/[id]">) {
  return (
    // Which film this is depends on the address, which is only known per request.
    <Suspense fallback={<FilmLoading />}>
      <FilmDetail params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const heroClass =
  "mx-auto grid w-full max-w-[1120px] grid-cols-[clamp(112px,23vw,236px)_minmax(0,1fr)] items-end " +
  "gap-[clamp(18px,4vw,44px)] px-4 pt-[clamp(28px,7vw,88px)]";

// Temporary, for issue #221: "?bg=a", "b", "c" or "none" shows one of the new tops of the page, so they can be compared.
const TREATMENTS = ["a", "b", "c", "none"] as const;
type Treatment = (typeof TREATMENTS)[number] | "current";

function treatmentOf(bg: string | string[] | undefined): Treatment {
  return TREATMENTS.find((treatment) => treatment === bg) ?? "current";
}

// Treatments a and c: the poster starts a little above the lower edge of the still, and the words start below it.
const heroUnderStillClass =
  "mx-auto grid w-full max-w-[1120px] grid-cols-[clamp(112px,23vw,236px)_minmax(0,1fr)] items-end " +
  "gap-[clamp(18px,4vw,44px)] px-4 pt-[calc(var(--still-height)-var(--still-overlap))]";

// Treatment b.
const heroFramedClass =
  "mx-auto grid w-full max-w-[1120px] grid-cols-[clamp(112px,23vw,236px)_minmax(0,1fr)] items-end " +
  "gap-x-[clamp(18px,4vw,44px)] gap-y-5 px-4 pt-[clamp(20px,4vw,44px)] " +
  "sm:grid-cols-[minmax(0,2fr)_minmax(0,var(--still-column))] sm:gap-x-[clamp(12px,2.5vw,28px)] sm:gap-y-7";

// How wide the framed still and the poster beside it are drawn. From 1600 pixels up the whole page is enlarged
// with the screen (see globals.css), so there each is a share of the screen's width and not a fixed size.
const FRAMED_STILL_SIZES = "(min-width: 1600px) 48.2vw, (min-width: 1152px) 771px, (min-width: 640px) 68vw, 100vw";
const FRAMED_POSTER_SIZES = "(min-width: 1600px) 18.1vw, (min-width: 1152px) 289px, (min-width: 640px) 26vw, 23vw";

async function FilmDetail({ params, searchParams }: Pick<PageProps<"/films/[id]">, "params" | "searchParams">) {
  const { id } = await params;
  const treatment = treatmentOf((await searchParams).bg);
  const page = await getFilmPage(id);
  if (!page) notFound();

  const { film, reviews, moreReviews, people, reader } = page;
  const filmRef = { filmId: film.id, tmdbId: film.tmdbId };
  const still = treatment === "current" || treatment === "none" ? null : await getFilmStill(film);

  // Treatment b: the still in its own frame. On a wide screen the poster and the frame stand side by side at
  // one height with the words under them. On a narrow one the frame is on top, and the poster is beside the words.
  const framed = treatment === "b" ? still : null;
  // Treatments a and c: the still across the top, the poster and the words starting at its lower edge.
  const across = (treatment === "a" || treatment === "c") && still !== null;

  return (
    <main className="pb-16">
      <PageTint color={film.accent} />

      <div className={`relative isolate ${across ? stillAcrossHeight : ""}`}>
        {treatment === "current" && film.backdrop && <Backdrop src={film.backdrop} />}
        {treatment === "a" && still && <StillAcross still={still} />}
        {treatment === "c" && still && <StillDuotone still={still} />}
        <div
          className={framed ? heroFramedClass : across ? heroUnderStillClass : heroClass}
          // Each column is as wide as its picture's shape asks, so the poster and the still come out the same height.
          style={framed ? ({ "--still-column": `${(3 * framed.width) / framed.height}fr` } as CSSProperties) : undefined}
        >
          {framed && (
            <div className="col-span-2 sm:col-span-1 sm:col-start-2 sm:row-start-1">
              <StillFrame still={framed} sizes={FRAMED_STILL_SIZES} />
            </div>
          )}
          <div className={framed ? "sm:col-start-1 sm:row-start-1" : undefined}>
            <Poster
              title={film.title}
              year={film.year}
              src={film.poster}
              color={film.accent}
              sizes={framed ? FRAMED_POSTER_SIZES : "(min-width: 1024px) 236px, 23vw"}
              transitionName={`poster-${film.id}`}
              decorative
            />
          </div>
          {/* Under a still across the page, the words never start above its lower edge, however many lines they are. */}
          <div className={framed ? "sm:col-span-2" : across ? "pt-(--still-overlap)" : undefined}>
            <h1 className="text-[clamp(30px,5.4vw,56px)] leading-[1.05] font-bold tracking-tight text-balance">
              {film.title}
            </h1>
            {/* On narrow screens this line sits over the bright part of the still, where gray text is too faint. */}
            <p className="mt-2.5 text-soft max-md:text-ink">
              {film.year}, directed by{" "}
              {/* A demo film has only the director's name, with no person to open. */}
              {film.directors && film.directors.length > 0 ? (
                <CrewNames people={film.directors} role="director" separator=" and " />
              ) : (
                film.director
              )}
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <LogFilmButton film={toPickedFilm(film)} variant="accent">
                Log this film
              </LogFilmButton>
              <WantToWatchButton film={filmToSave(film)} />
              <AddToListButton film={filmToSave(film)} />
              <PairThisFilmButton film={filmToSave(film)} />
            </div>
            <FavouriteButton film={filmToSave(film)} />
            {/* The person's own rating and logs of this film. Logging it again from here is a rewatch. */}
            <MyLogsOnFilm film={filmRef} standIn={logsOfFilm(await getStandInLogs(), filmRef)} />
            <PairedWithLine film={filmToSave(film)} />
          </div>
        </div>
      </div>

      <div className="mx-auto mt-10 grid w-full max-w-[1120px] gap-x-12 gap-y-10 px-4 min-[820px]:grid-cols-[minmax(0,1fr)_260px]">
        <div>
          <p className="max-w-[62ch] text-[17px] text-pretty">{film.synopsis}</p>
          <p className="mt-2 text-sm text-soft">
            {film.genre}
            {/* A runtime of 0 means we do not know it. */}
            {film.runtime > 0 && (
              <>
                , <Runtime minutes={film.runtime} />
              </>
            )}
          </p>

          <Scores film={film} />

          <Credits film={film} />

          {film.wikidataId ? (
            // The fuller awards come from two other sites. Until they answer, the page shows what it already has.
            <Suspense fallback={<RecognitionBlock recognition={recognition(film)} />}>
              <FullRecognition film={film} />
            </Suspense>
          ) : (
            <RecognitionBlock recognition={recognition(film)} />
          )}

          <FilmSections
            reviews={
              <FilmReviews
                key={film.id}
                film={filmRef}
                reviews={reviews}
                more={moreReviews}
                people={people}
                reader={reader}
                standIn={logsOfFilm(await getStandInLogs(), filmRef)}
                said={await getSaidAboutMine()}
              />
            }
          />
        </div>

        {/* The row waits on TMDB, and the page does not wait on the row. */}
        <Suspense fallback={null}>
          <MoreLikeThis film={film} />
        </Suspense>
      </div>

      {/* TMDB's terms ask for their logo next to this notice. */}
      <p className="mx-auto mt-14 flex w-full max-w-[1120px] flex-wrap items-center gap-x-3 gap-y-2 px-4 text-sm text-soft">
        <Image src="/tmdb.svg" alt="TMDB" width={77} height={10} className="shrink-0" />
        <span>
          Film details and images come from TMDB. This product uses the TMDB API but is not endorsed or certified by
          TMDB. {wikidataSentence(film.details)}
        </span>
      </p>
    </main>
  );
}

/** Films that go with this one, each a poster that opens its film. Nothing at all, heading included, when there are none. */
async function MoreLikeThis({ film }: { film: Film }) {
  const films = await getMoreLikeThis(film);
  if (films.length === 0) return null;

  return (
    <aside>
      <h2 className="text-xl leading-tight font-semibold">More like this</h2>
      {/* Three across under the page on a narrow screen, two across in the column beside it on a wide one. */}
      <ul className="mt-3.5 grid max-w-[420px] grid-cols-3 gap-2.5 min-[820px]:grid-cols-2">
        {films.map((other) => (
          <li key={other.id}>
            <Lean>
              <Poster
                title={other.title}
                year={other.year}
                src={other.poster}
                color={other.accent}
                href={`/films/${other.id}` as Route}
                sizes="(min-width: 820px) 125px, 140px"
              />
            </Lean>
          </li>
        ))}
      </ul>
    </aside>
  );
}

// The grid the credits and the recognition share, so their labels and values line up.
const creditsClass =
  "grid max-w-[62ch] gap-y-2.5 min-[480px]:grid-cols-[8.5rem_minmax(0,1fr)] min-[480px]:gap-x-4 min-[480px]:gap-y-1.5";

/** Who made the film and where it is from, one quiet line each. Nothing at all for a film with no details. */
function Credits({ film }: { film: Film }) {
  const rows = creditRows(film.details);
  if (rows.length === 0) return null;

  return (
    <dl className={`mt-8 ${creditsClass}`}>
      {rows.map((row) => (
        // On a wide screen the div steps aside, so every label and value lines up on the one grid.
        <div key={row.label} className="min-[480px]:contents">
          <dt className="text-sm text-soft min-[480px]:leading-6">{row.label}</dt>
          <dd className="text-pretty">
            {row.crew ? <CrewNames people={row.crew.people} role={row.crew.role} /> : row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** The recognition block with the fuller awards, once Wikidata and Wikipedia have answered. */
async function FullRecognition({ film }: { film: Film }) {
  // Null when neither answered. The block then shows what the film already had, the same as while waiting.
  const found = await getFilmAwards(film.wikidataId ?? "", film.wikipediaTitle ?? "");
  return <RecognitionBlock recognition={recognition(film, found)} />;
}

// What the licence of Wikipedia's text is called, and where it can be read.
const WIKIPEDIA_LICENCE = { name: "CC BY-SA 4.0", url: "https://creativecommons.org/licenses/by-sa/4.0/" };

const quietLinkClass =
  "rounded-xs underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink motion-reduce:transition-none";

/**
 * How the film was received: its premiere, its awards and the National Film Registry, and under them one
 * quiet line crediting where the awards and a checked premiere came from. It looks like the credits and sits a little apart from them.
 * Nothing at all for a film with none of these.
 */
function RecognitionBlock({ recognition: { rows, credits } }: { recognition: Recognition }) {
  if (rows.length === 0) return null;

  return (
    <>
      <dl className={`mt-5 ${creditsClass}`}>
        {rows.map((row) => (
          <div key={row.label} className="min-[480px]:contents">
            <dt className="text-sm text-soft min-[480px]:leading-6">{row.label}</dt>
            <dd className={row.quiet ? "text-sm text-pretty text-soft min-[480px]:leading-6" : "text-pretty"}>
              <AwardLines lines={row.lines} together={row.quiet} />
              {row.more && (
                <details className="group open:flex open:flex-col">
                  <summary className={`w-fit cursor-pointer list-none group-open:order-last text-sm text-soft min-[480px]:leading-6 [&::-webkit-details-marker]:hidden ${quietLinkClass}`}>
                    <span className="group-open:hidden">{row.more.summary}</span>
                    <span className="hidden group-open:inline">Show fewer</span>
                  </summary>
                  <AwardLines lines={row.more.lines} together={row.quiet} />
                </details>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {credits.length > 0 && (
        <p className="mt-2 max-w-[62ch] text-xs text-pretty text-soft">
          Sources:{" "}
          {credits.map((credit, index) => (
            <span key={credit.url}>
              {index > 0 && " and "}
              <a href={credit.url} className={quietLinkClass} rel="noreferrer">
                {credit.source === "wikipedia" ? `Wikipedia, “${credit.title}”` : credit.title}
              </a>
              {credit.source === "wikipedia" && (
                <>
                  {" "}
                  (
                  <a href={WIKIPEDIA_LICENCE.url} className={quietLinkClass} rel="license noreferrer">
                    {WIKIPEDIA_LICENCE.name}
                  </a>
                  )
                </>
              )}
            </span>
          ))}
          .
        </p>
      )}
    </>
  );
}

/** Awards one to a line, or together on one wrapped line with a semicolon between them. Each is plain text. */
function AwardLines({ lines, together = false }: { lines: string[]; together?: boolean }) {
  if (!together) {
    return lines.map((line) => (
      <span key={line} className="block">
        {line}
      </span>
    ));
  }
  return lines.map((line, index) => (
    // Each award keeps to itself where it can, so a line breaks between two awards and not inside a name.
    <span key={line} className="inline-block max-w-full">
      {line}
      {index < lines.length - 1 && ";\u00a0"}
    </span>
  ));
}

const scoreClass = "block text-[clamp(38px,6vw,58px)] leading-none font-semibold tracking-[-0.03em] tabular-nums";

// A score that opens the closer look carries a hairline under it, the way a quiet link does.
const scoreButtonClass =
  "cursor-pointer underline decoration-soft/50 decoration-1 underline-offset-[0.18em] " +
  "transition-colors duration-150 ease-out hover:decoration-ink";

/**
 * The two scores, side by side. Everyone is always gray. Your taste takes the film's color.
 * Where the ratings behind the Everyone score are known, the score is a button that opens a closer look at them.
 *
 * A film with too few ratings here starts from TMDB's average: it stands as the Everyone score, and the line under it
 * says it is TMDB's. So the Your taste score beside it is never a number that seems to start from nobody (see everyonePlace).
 */
async function Scores({ film }: { film: Film }) {
  const place = everyonePlace(film);
  const breakdown = await getScoreBreakdown(film);
  const filmRef = { filmId: film.id, tmdbId: film.tmdbId };

  return (
    <dl className="mt-6 flex flex-wrap gap-x-[clamp(24px,5vw,52px)] gap-y-5">
      <div>
        <dt className="text-sm text-soft">Everyone</dt>
        {place.kind === "none" ? (
          <dd className="mt-1.5 max-w-[16ch] text-xl leading-tight text-soft">
            {breakdown ? (
              <ScoreBreakdownButton
                filmTitle={film.title}
                film={filmRef}
                breakdown={breakdown}
                label={`${place.words}. See how many there are`}
                className={`${scoreButtonClass} text-left underline-offset-4 hover:text-ink`}
              >
                {place.words}
              </ScoreBreakdownButton>
            ) : (
              place.words
            )}
          </dd>
        ) : (
          <dd className="mt-1.5">
            {/* As tall as the number and at least this wide, so nothing moves when a covered score is shown. */}
            <span className="flex h-[clamp(38px,6vw,58px)] min-w-28 items-center">
              <CoveredScore filmTitle={film.title} size="block">
                {/* The closer look is at the ratings made here, so a score that is TMDB's average does not open it. */}
                {place.kind === "everyone" && breakdown ? (
                  <ScoreBreakdownButton
                    filmTitle={film.title}
                    film={filmRef}
                    breakdown={breakdown}
                    label={`Everyone score ${place.score}. See how the ratings spread`}
                    className={scoreButtonClass}
                  >
                    <span className={`${scoreClass} text-everyone`}>{place.score}</span>
                  </ScoreBreakdownButton>
                ) : (
                  <span className={`${scoreClass} text-everyone`}>{place.score}</span>
                )}
              </CoveredScore>
            </span>
            {place.kind === "everyone" ? (
              <span className="mt-1.5 block text-sm text-soft tabular-nums">from {place.ratings}&nbsp;ratings</span>
            ) : (
              <span className="mt-1.5 block max-w-[26ch] text-sm text-pretty text-soft">{place.source}</span>
            )}
          </dd>
        )}
      </div>
      {/* The site's guess of this person's rating, and their own call. Nothing once they have rated the film. */}
      <YourTaste film={toPickedFilm(film)} usual={usualRatingOf(film)} standIn={await getStandInLogs()} />
    </dl>
  );
}

/** Gray boxes in the same places as the real page, so nothing jumps when it arrives. */
function FilmLoading() {
  return (
    <main aria-busy="true" aria-label="Loading the film" className="pb-16">
      <div className={heroClass}>
        <div className="aspect-[2/3] rounded-poster bg-raised" />
        <div>
          <div className="h-[clamp(32px,5.6vw,58px)] w-[min(420px,80%)] rounded-button bg-raised" />
          <div className="mt-3 h-5 w-48 max-w-[60%] rounded-button bg-raised" />
        </div>
      </div>
    </main>
  );
}
