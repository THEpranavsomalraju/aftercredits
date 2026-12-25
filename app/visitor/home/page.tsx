import type { Metadata } from "next";
import Link from "next/link";
import { cache, Suspense, type ReactNode } from "react";
import { buttonClass } from "@/components/button";
import { DoubleBillLayout } from "@/components/double-bill";
import { FirstVisitCarousel } from "@/components/first-visit-carousel";
import { APP_NAME, CARD_MIN_FILMS, EVERYONE_MIN_RATINGS, RATING_MAX } from "@/lib/config";
import { thisMoment } from "@/lib/films/layers";
import { getFirstVisit } from "@/lib/home/first-visit";

// The home page a visitor who is not signed in gets (#261): what the site is, some films, and what is different
// here. Nobody opens it by name. The sign-in gate (proxy.ts) hands a signed-out visitor's request for "/" to it.
//
// Every claim on it is true of the code, and the promises page (app/promises/page.tsx) says the same things in
// full. Read the code before changing one, as docs/VOICE.md asks. Where each is true:
// - Double bills: lib/films/programme.ts picks the day's, and components/double-bills-section.tsx is a person's own.
// - Reviews and Thoughts: the three questions are in lib/reviews/check/prompt.ts, the tabs in
//   lib/reviews/check/standing.ts and the appeal in lib/reviews/check/appeals.ts.
// - The Everyone score: lib/scores/measures.ts, with its numbers in lib/config.ts.
// - "You on film": lib/card/card.ts, and CARD_MIN_FILMS.
// - The import: lib/letterboxd/parse.ts and lib/letterboxd/extras.ts read the files named here.
// - In progress: none of it is built. Each is an open issue: the Your taste score (#214, TASTE_SCORE_SHOWN is
//   false), people who rate like you (#51), replies (#215), a year's look back (#288). It names no date.

export const metadata: Metadata = {
  title: APP_NAME,
  // The layout above asks search engines to leave people's pages out. This page is the front door.
  robots: { index: true, follow: true },
};

/** The page's films, asked for once however many parts of the page show them. */
const firstVisit = cache(async () => getFirstVisit(await thisMoment()));

const column = "mx-auto w-full max-w-[1120px] px-4";
const quietLink = "tap-room rounded-xs underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink hover:decoration-ink";

export default function FirstVisitHome() {
  return (
    <>
      <header className={`${column} relative z-10 flex h-[68px] items-center`}>
        <p className="mr-auto text-[21px] font-bold tracking-tight">{APP_NAME}</p>
        <Link href="/join" className="flex min-h-11 items-center font-medium text-soft transition-colors duration-150 ease-out hover:text-ink">
          Sign in
        </Link>
      </header>

      <main id="content" tabIndex={-1} className="flex-1 pb-16 sm:pb-24">
        <section className={`${column} pt-5 pb-9 sm:pt-12 sm:pb-12`}>
          <h1 className="text-[clamp(44px,7vw,76px)] leading-[0.95] font-bold tracking-[-0.035em]">You’re early</h1>
          <div className="mt-5 max-w-[56ch] space-y-3 text-[17px] text-pretty text-soft sm:text-lg">
            <p>
              You open a film’s reviews to see what people made of it, and the first ten are one-line jokes. Here those are one tab over,
              in Thoughts, and Reviews holds the ones that say something about the film.
            </p>
            <p>It’s in beta and hardly anyone has written yet. Import your history or review a few films, and you’re among the first.</p>
          </div>
          <div className="mt-6 flex gap-3 max-sm:flex-col sm:flex-wrap">
            <Link href="/join" className={buttonClass("accent")}>
              Create account
            </Link>
            <Link href="/try" className={buttonClass("quiet")}>
              See your film history first
            </Link>
          </div>
        </section>

        <Suspense fallback={<CarouselLoading />}>
          <Films />
        </Suspense>

        <section aria-labelledby="different" className={`${column} mt-12 sm:mt-16`}>
          <h2 id="different" className="text-[clamp(28px,3.6vw,40px)] leading-[1.05] font-bold tracking-[-0.025em]">
            What’s different
          </h2>
          <p className="mt-3 max-w-[50ch] text-[17px] text-pretty text-soft">
            Log a film, give it up to {RATING_MAX} stars, write as much or as little as you want. That part you know. The rest you might not.
          </p>

          <div className="mt-8 border-t border-line sm:mt-10">
            <Part
              heading="Double bills"
              words="Two films and one line on what links them. The Films page has a new one every day, and you programme your own on your profile. “Same director” is reason enough."
            >
              <Suspense fallback={<BillLoading />}>
                <BillOfTheDay />
              </Suspense>
            </Part>

            <Part
              heading="Reviews and Thoughts"
              words="An automated check reads each public review when it’s published and asks three things: is it about the film, does it say what you thought, does it point to something in it. Three yeses and it’s in Reviews. Anything else is in Thoughts. Nothing is hidden, and if it gets yours wrong, a person decides."
            >
              <SortedSpecimen />
            </Part>

            <Part
              heading="The Everyone score"
              words={`One gray number per film, built to stand up to review bombing. A few ratings at one extreme barely move it, an account that has rated almost nothing counts for less, and a sudden rush of ratings waits before it joins. Until ${EVERYONE_MIN_RATINGS} people here have rated a film, it shows TMDB’s average and says so.`}
            >
              <Suspense fallback={<div className="h-[136px]" />}>
                <ScoreSpecimen />
              </Suspense>
            </Part>

            <Part
              heading="You on film"
              words={`Log ${CARD_MIN_FILMS} films and your profile prints a card from them: one line for each film, in its poster’s colour, and under it what the log shows, like the director you’ve watched most. It saves as a picture.`}
            >
              <Suspense fallback={<CardSpecimen colours={[]} />}>
                <CardInPosterColours />
              </Suspense>
            </Part>

            <Part
              heading="Your Letterboxd history"
              words="Choose your export and all of it is imported in one go. You decide whether its reviews are published, and you can look at what’s in the file before you make an account."
              after={
                <p className="mt-4">
                  <Link href="/try" className={quietLink}>
                    See your film history first
                  </Link>
                </p>
              }
            >
              <ExportSpecimen />
            </Part>

            <Part
              heading="In progress"
              words="Some of what’s planned only works once enough people are here: a score from people whose taste runs like yours, and a way to find them. Replies under reviews and a look back at your year are planned too. Each gets built as the numbers grow, and a few people try it first."
            >
              <PlannedSpecimen />
            </Part>
          </div>
        </section>

        <section className={`${column} mt-12 sm:mt-16`}>
          <p className="max-w-[44ch] text-[clamp(20px,2.2vw,24px)] leading-[1.35] font-semibold tracking-[-0.01em] text-pretty">
            Made by four students, for people who take films as more than entertainment.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
            <Link href="/join" className={buttonClass("accent")}>
              Create account
            </Link>
            <Link href="/promises" className={`${quietLink} text-soft`}>
              What you can count on
            </Link>
          </div>
        </section>
      </main>
    </>
  );
}

/** One thing that is different: its name and what it is, and beside them a piece of the site that shows it. */
function Part({ heading, words, after, children }: { heading: string; words: string; after?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-x-14 gap-y-6 border-b border-line py-8 sm:py-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)]">
      <div>
        <h3 className="text-xl leading-[1.3] font-semibold tracking-[-0.01em]">{heading}</h3>
        <p className="mt-2 max-w-[46ch] text-pretty text-soft">{words}</p>
        {after}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

async function Films() {
  const { films, real } = await firstVisit();
  if (films.length === 0) return null;
  // The day's films stand under no heading. Only the made-up films of a copy with no TMDB token are named.
  return <FirstVisitCarousel heading={real ? undefined : "Made-up films"} films={films} />;
}

/** Gray boxes in the same places as the carousel, so nothing jumps when it arrives. */
function CarouselLoading() {
  return (
    <div aria-busy="true" aria-label="Loading films">
      <div className="mt-3 flex h-[462px] items-center justify-center gap-[18px] overflow-hidden max-sm:h-[380px]">
        {[0, 1, 2, 3, 4].map((box) => (
          <div key={box} className="aspect-[2/3] w-[clamp(176px,23vw,258px)] flex-none rounded-poster bg-raised" />
        ))}
      </div>
      <div className="min-h-[112px] sm:min-h-[120px]" />
    </div>
  );
}

/** The Films page's double bill of the day, laid out as it is there. Its films are not links: a film's page needs an account. */
async function BillOfTheDay() {
  const { bill } = await firstVisit();
  if (!bill) return null;
  const [first, second] = bill.films;
  return (
    <DoubleBillLayout
      films={[first, second]}
      line={bill.line}
      minutes={bill.minutes}
      lead={<p className="text-sm font-medium text-soft">Double bill of the day</p>}
    />
  );
}

function BillLoading() {
  return (
    <div aria-hidden="true" className="grid max-w-[286px] grid-cols-2 gap-3.5">
      <div className="aspect-[2/3] rounded-poster bg-raised" />
      <div className="aspect-[2/3] rounded-poster bg-raised" />
    </div>
  );
}

/**
 * What a writer sees on their own review when the check put it in Thoughts, in the words of
 * components/my-review-check.tsx and with the tabs of a film page. The review is an example written for this
 * picture: nobody's, and of no film. A picture of the screen, so it is not read out and nothing in it can be pressed.
 */
function SortedSpecimen() {
  return (
    <div aria-hidden="true" className="max-w-[420px] select-none">
      <div className="flex gap-[26px] border-b border-line">
        <span className="-mb-px flex min-h-11 items-center border-b-2 border-transparent font-semibold text-soft">Reviews</span>
        <span className="-mb-px flex min-h-11 items-center border-b-2 border-ink font-semibold">Thoughts</span>
      </div>
      <p className="mt-5 font-read text-[19px] leading-[1.5]">Cinema is back.</p>
      <p className="mt-4 text-[15px] font-semibold">In Thoughts</p>
      <p className="mt-1 text-soft">It doesn’t point to anything in the film.</p>
      <span className="mt-4 inline-flex min-h-11 items-center rounded-button bg-raised px-5 font-semibold">This is a review</span>
    </div>
  );
}

/** One of the day's films with the number its page shows today, in the words its page uses. Always gray. */
async function ScoreSpecimen() {
  const { score } = await firstVisit();
  if (!score) return null;
  return (
    <div>
      <p className="text-sm text-soft">Everyone</p>
      <p className="mt-1 text-[64px] leading-none font-semibold tracking-[-0.03em] text-everyone tabular-nums">{score.score}</p>
      <p className="mt-2 max-w-[24ch] text-sm leading-[1.4] text-soft">{score.source}</p>
      <p className="mt-3 text-sm">
        <span className="font-read text-[17px] italic">{score.title}</span> <span className="text-soft tabular-nums">{score.year}</span>
      </p>
    </div>
  );
}

async function CardInPosterColours() {
  const { films, real } = await firstVisit();
  return <CardSpecimen colours={real ? films.map((film) => film.accent) : []} />;
}

// The strip on the card below: how wide each line is and how brightly it is printed, in turn. The numbers are
// only a drawing of a strip. They are nobody's log.
const STRIP = [3, 1, 2, 5, 1, 1, 3, 2, 1, 4, 1, 2, 2, 6, 1, 3, 1, 1, 2, 4, 1, 2, 3, 1, 5, 2, 1, 1, 3, 2, 1, 4, 2, 1, 2, 3, 1, 1, 5, 2, 3, 1, 2, 1, 4, 1, 2, 3];

/**
 * A drawing of the "You on film" card: the paper, and a strip of lines. With TMDB's films above, the lines take
 * those posters' colours, as a card's lines take the colours of the posters in a log. It names nobody and counts
 * nothing, because there is no log behind it.
 */
function CardSpecimen({ colours }: { colours: string[] }) {
  return (
    <div aria-hidden="true" className="w-[calc(100%-8px)] max-w-[400px] translate-x-1 -rotate-1 overflow-hidden rounded-[3px] bg-[var(--print-paper)] select-none">
      <p className="px-5 pt-4 pb-3 text-[26px] leading-none font-bold tracking-[-0.025em] text-[var(--print-paper-ink)]">You on film</p>
      <div className="bg-[var(--print-field)] px-5 py-5">
        <div className="flex h-[112px] gap-[3px] bg-[var(--print-black)]">
          {STRIP.map((width, index) => {
            const colour = colours.length > 0 && index % 3 !== 1 ? colours[(index * 5) % colours.length] : "var(--print-light)";
            return <i key={index} style={{ flexGrow: width, background: colour, opacity: 0.35 + ((index * 7) % 10) / 16 }} />;
          })}
        </div>
      </div>
      <div className="h-9" />
    </div>
  );
}

/** Which files of a Letterboxd export are read, and where each ends up. Set as the film page sets a film's credits. */
function ExportSpecimen() {
  const rows: [string, string][] = [
    ["diary.csv, ratings.csv, watched.csv", "Your log"],
    ["reviews.csv", "Your reviews, private unless you say"],
    ["watchlist.csv", "Want to watch"],
    ["lists", "Your lists"],
  ];
  return (
    <dl className="grid max-w-[460px] gap-x-6 text-[15px] sm:grid-cols-[auto_1fr]">
      {rows.map(([file, becomes]) => (
        <div key={file} className="contents">
          <dt className="pt-2 text-soft sm:py-2">{file}</dt>
          <dd className="border-b border-line pb-2 sm:border-0 sm:py-2">{becomes}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What is planned and not built, and what each one waits on. A plain list: there is nothing of these to show yet. */
function PlannedSpecimen() {
  const rows: [string, string][] = [
    ["Your taste score", "More ratings here"],
    ["People who rate like you", "More people here"],
    ["Replies under a review", "Reviews to reply to"],
    ["Your year", "A year of your log"],
  ];
  return (
    <div className="max-w-[460px] text-[15px]">
      <p className="text-sm text-soft">Not built yet</p>
      <dl className="mt-1 grid gap-x-6 sm:grid-cols-[auto_1fr]">
        {rows.map(([planned, waitsOn]) => (
          <div key={planned} className="contents">
            <dt className="pt-2 sm:py-2">{planned}</dt>
            <dd className="border-b border-line pb-2 text-soft sm:border-0 sm:py-2">{waitsOn}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
