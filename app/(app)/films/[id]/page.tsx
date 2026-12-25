import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AddToListButton } from "@/components/add-to-list";
import { CrewNames } from "@/components/crew-names";
import { FilmCast } from "@/components/film-cast";
import { StillAcross, stillAcrossHeight } from "@/components/film-still";
import { FilmReviews } from "@/components/film-reviews";
import { reviewTabFrom } from "@/lib/reviews/wire";
import { getMyAccount } from "@/lib/people/source";
import { getThanksForMine } from "@/lib/responses/source";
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
import { toPairedFilm } from "@/lib/double-bills/model";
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

// On a narrow screen the words are taller than the poster, so both start at the top and no gap opens above the poster.
// On a phone the grid has a second row, for the buttons (see heroWideClass), and no gap above it.
const heroClass =
  "mx-auto grid w-full max-w-[1120px] grid-cols-[clamp(112px,23vw,236px)_minmax(0,1fr)] items-end " +
  "gap-[clamp(18px,4vw,44px)] px-4 pt-[clamp(28px,7vw,88px)] max-sm:items-start max-[559px]:gap-y-0";

// On a phone the column beside the poster is too narrow for the buttons, which stood one under another and left
// the space under the poster empty. As in the demo, they and what follows them run the whole width there, under
// the poster: the words beside the poster step aside (heroWordsClass) so this is a row of the grid.
const heroWordsClass = "max-[559px]:contents";
const heroWideClass = "max-[559px]:col-span-2";
// The four buttons: two to a row on a phone, each as wide as its half. A line about a press that failed has a row.
const heroActionsClass =
  "mt-5 flex flex-wrap gap-3 max-[559px]:grid max-[559px]:grid-cols-2 max-[559px]:[&>button]:w-full max-[559px]:[&>p]:col-span-2";

// A director's name is set like a credit on a title card: the reading serif in italic, a step larger than the line
// it sits in, and in the ink color. "Directed by" and the year around it stay as they are.
const directorClass = "font-read text-[1.2em] leading-none text-ink italic";

// Under a still: the poster starts a little above the still's lower edge, and the words start below it.
const heroUnderStillClass =
  "mx-auto grid w-full max-w-[1120px] grid-cols-[clamp(112px,23vw,236px)_minmax(0,1fr)] items-end " +
  "gap-[clamp(18px,4vw,44px)] px-4 pt-[calc(var(--still-height)-var(--still-overlap))] max-sm:items-start max-[559px]:gap-y-0";

async function FilmDetail({ params, searchParams }: PageProps<"/films/[id]">) {
  const { id } = await params;
  const page = await getFilmPage(id);
  if (!page) notFound();

  const { film, reviews, moreReviews, newestReviews, thoughts, people, reader } = page;
  const filmRef = { filmId: film.id, tmdbId: film.tmdbId };
  // What both tabs of the film's reviews are given.
  const forReviews = { film: filmRef, people, reader, account: await getMyAccount(), standIn: logsOfFilm(await getStandInLogs(), filmRef), thanks: await getThanksForMine() };
  // Null for a film with no still worth showing. Its page then has a plain top: the poster and the words.
  const still = await getFilmStill(film);
  const fromWikidata = wikidataSentence(film.details);

  return (
    <main className="pb-16">
      <PageTint color={film.accent} />

      <div className={`relative isolate ${still ? stillAcrossHeight : ""}`}>
        {still && <StillAcross still={still} />}
        <div className={still ? heroUnderStillClass : heroClass}>
          <Poster
            title={film.title}
            year={film.year}
            src={film.poster}
            color={film.accent}
            sizes="(min-width: 1024px) 236px, 23vw"
            transitionName={`poster-${film.id}`}
            decorative
          />
          <div className={heroWordsClass}>
            {/* Under a still the words never start above its lower edge, however many lines they are. */}
            <div className={still ? "pt-(--still-overlap)" : undefined}>
              <h1 className="text-[clamp(30px,5.4vw,56px)] leading-[1.05] font-bold tracking-tight text-balance">
                {film.title}
              </h1>
              <p className="mt-2.5 text-soft">
                {film.year}, directed by{" "}
                {/* A demo film has only the director's name, with no person to open. */}
                {film.directors && film.directors.length > 0 ? (
                  <CrewNames people={film.directors} role="director" separator=" and " nameClass={directorClass} />
                ) : (
                  <span className={directorClass}>{film.director}</span>
                )}
              </p>
            </div>
            <div className={heroWideClass}>
              <div className={heroActionsClass}>
                <LogFilmButton film={toPickedFilm(film)} variant="accent">
                  Log this film
                </LogFilmButton>
                <WantToWatchButton film={filmToSave(film)} />
                <AddToListButton film={filmToSave(film)} />
                <PairThisFilmButton film={toPairedFilm(filmToSave(film), film.director)} />
              </div>
              <FavouriteButton film={filmToSave(film)} />
              {/* The person's own rating and logs of this film. Logging it again from here is a rewatch. */}
              <MyLogsOnFilm film={filmRef} standIn={logsOfFilm(await getStandInLogs(), filmRef)} />
              <PairedWithLine film={filmToSave(film)} />
            </div>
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

          <FilmCast cast={film.details?.cast ?? []} />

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
            // `?tab=thoughts` opens the film on Thoughts (#44).
            tab={reviewTabFrom((await searchParams).tab)}
            reviews={<FilmReviews key={film.id} {...forReviews} reviews={reviews} more={moreReviews} newest={newestReviews} mineInThoughts={thoughts?.mine} />}
            thoughts={
              thoughts && {
                counts: thoughts.counts,
                list: (
                  <FilmReviews key={film.id} {...forReviews} tab="thoughts" reviews={thoughts.reviews} more={thoughts.next} mineInThoughts={thoughts.mine} />
                ),
              }
            }
          />
        </div>

        {/* The row waits on TMDB, and the page does not wait on the row. */}
        <Suspense fallback={null}>
          <MoreLikeThis film={film} />
        </Suspense>
      </div>

      {/* The TMDB credit is in the footer of every page (components/site-footer.tsx). What came from Wikidata is said here, beside it. */}
      {fromWikidata && <p className="mx-auto mt-14 w-full max-w-[1120px] px-4 text-sm text-soft">{fromWikidata}</p>}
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
    <dl className={`mt-7 ${creditsClass}`}>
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
                  <summary className={`w-fit cursor-pointer list-none group-open:order-last text-sm text-soft max-sm:py-3 min-[480px]:leading-6 [&::-webkit-details-marker]:hidden ${quietLinkClass}`}>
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

/**
 * Gray boxes in the same places as the real page, so nothing jumps when it arrives.
 *
 * It keeps the room a still takes, because nearly every real film has one, and the page cannot know before
 * the film arrives. A film with no still then moves up into that room once. The other way round, every film
 * with a still moved down.
 */
function FilmLoading() {
  return (
    <main aria-busy="true" aria-label="Loading the film" className="pb-16">
      <div className={`relative isolate ${stillAcrossHeight}`}>
        <div className={heroUnderStillClass}>
          <div className="aspect-[2/3] rounded-poster bg-raised" />
          {/* The title, the line under it, the row of buttons and the favourite link, each as tall as the real one. */}
          <div className={heroWordsClass}>
            <div className="pt-(--still-overlap)">
              <div className="h-[clamp(32px,5.67vw,59px)] w-[min(420px,80%)] rounded-button bg-raised" />
              <div className="mt-2.5 h-6 w-48 max-w-[60%] rounded-button bg-raised" />
            </div>
            {/* On a phone the buttons are two rows of two, the whole width. */}
            <div className={heroWideClass}>
              <div className="mt-5 h-11 w-[min(520px,100%)] rounded-button bg-raised max-sm:h-[100px] max-sm:w-[348px] max-[559px]:w-full" />
              <div className="mt-3 h-[33px]" />
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
