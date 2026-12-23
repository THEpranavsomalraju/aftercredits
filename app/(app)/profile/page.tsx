import type { Metadata, Route } from "next";
import Link from "next/link";
import { Suspense, type CSSProperties } from "react";
import { Button } from "@/components/button";
import { DoubleBillsSection } from "@/components/double-bills-section";
import { DownloadData } from "@/components/download-data";
import { ListsSection } from "@/components/lists-section";
import { FavouritesSection } from "@/components/favourites-section";
import { HideScoresSwitch } from "@/components/hide-scores-switch";
import { ImportLine } from "@/components/import-line";
import { ImportedFilms } from "@/components/imported-films";
import { LogFilmButton } from "@/components/log-film";
import { Poster } from "@/components/poster";
import { ProfileCounts } from "@/components/profile-counts";
import { ProfileHeader } from "@/components/profile-header";
import { Stars } from "@/components/star-rating";
import { WantToWatchSection } from "@/components/want-to-watch-section";
import { PlayMyTaste } from "@/components/taste-story";
import { PROFILE_NEWEST_LOGS } from "@/lib/config";
import { getMyLogsToExport } from "@/lib/export/source";
import { formatDay, formatMonth } from "@/lib/format";
import { logStatus, watchDetailsLine } from "@/lib/logs/log";
import { newestEntries, type LogEntry } from "@/lib/profile/months";
import { getMyProfile } from "@/lib/profile/source";
import { getMyTasteStory } from "@/lib/taste/source";

export const metadata: Metadata = { title: "Profile" };

// Your own profile: how much you have logged, and every film in your log.
export default function ProfilePage() {
  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 pt-7 pb-16">
      <ProfileHeader />
      <Suspense fallback={<ProfileLoading />}>
        <ProfileBody />
      </Suspense>

      <section className="mt-14 max-w-[760px]">
        <h2 className="text-xl leading-tight font-semibold">Scores</h2>
        <HideScoresSwitch />
      </section>

      <section aria-labelledby="your-data" className="mt-14 max-w-[760px]">
        <h2 id="your-data" className="text-xl leading-tight font-semibold">
          Your data
        </h2>
        <p className="mt-2 max-w-[52ch] text-soft">
          Everything you have put in, as one zip of files other tools can read: your log and reviews, Want to watch,
          and your lists. Private logs are in it too, because it is yours.
        </p>
        {/* The button waits for the logs, so a press always gets all of them. */}
        <Suspense
          fallback={
            <Button variant="quiet" disabled className="mt-4">
              Download everything
            </Button>
          }
        >
          <DownloadMyData />
        </Suspense>
      </section>

      <form action="/auth/sign-out" method="post" className="mt-14">
        <Button type="submit" variant="quiet">
          Sign out
        </Button>
      </form>
      <p className="mt-4 text-sm text-soft"><Link href="/promises" className="tap-room underline decoration-line underline-offset-4 hover:text-ink">What you can count on</Link></p>
    </main>
  );
}

async function ProfileBody() {
  const profile = await getMyProfile();
  const newest = newestEntries(profile.months, PROFILE_NEWEST_LOGS);

  return (
    <>
      <ProfileCounts filmCount={profile.filmCount} followingCount={profile.followingCount} />
      <ImportLine />
      <PlayMyTaste story={await getMyTasteStory()} />

      {/* What they watched lately comes before the long lists. The whole log is further down. */}
      {newest.length > 0 && (
        <section aria-labelledby="newest-logs" className="mt-10 max-w-[760px]">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <h2 id="newest-logs" className="text-xl leading-tight font-semibold">
              Watched lately
            </h2>
            <a href="#your-log" className="tap-room text-sm text-soft underline decoration-line underline-offset-4 hover:text-ink">
              See your whole log
            </a>
          </div>
          <ul className="mt-2">
            {newest.map((entry) => (
              <LogRow key={entry.log.id} {...entry} heading="h3" />
            ))}
          </ul>
        </section>
      )}

      <FavouritesSection />
      <DoubleBillsSection />
      <WantToWatchSection />
      <ListsSection />
      <ImportedFilms />

      <section id="your-log" aria-labelledby="your-log-heading" className="mt-10 max-w-[760px] scroll-mt-20">
        <h2 id="your-log-heading" className="text-xl leading-tight font-semibold">
          Your log
        </h2>

        {profile.months.length === 0 ? (
          <>
            <p className="mt-2 max-w-[46ch] text-soft">
              Nothing logged yet. Log the last film you watched, and it starts here.
            </p>
            <div className="mt-4">
              <LogFilmButton>Log a film</LogFilmButton>
            </div>
          </>
        ) : (
          profile.months.map(({ month, entries }) => (
            <section key={month} aria-label={formatMonth(month)}>
              <h3 className="mt-7 border-b border-line pb-2 text-sm text-soft">{formatMonth(month)}</h3>
              <ul>
                {entries.map((entry) => (
                  <LogRow key={entry.log.id} {...entry} heading="h4" />
                ))}
              </ul>
            </section>
          ))
        )}
      </section>
    </>
  );
}

async function DownloadMyData() {
  return <DownloadData logs={await getMyLogsToExport()} />;
}

/**
 * One logged film, set like a line in a cinema programme: a small poster, the
 * title, its credit and how it was watched, then the rating, what was written, and the day.
 * `heading` is the title's level, one below the heading the row sits under.
 */
function LogRow({ log, film, heading: Heading }: LogEntry & { heading: "h3" | "h4" }) {
  const details = watchDetailsLine(log);

  return (
    <li
      className="grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b border-line py-3 sm:grid-cols-[44px_minmax(0,1fr)_auto_96px_52px] sm:gap-x-5"
      // Stars take the film's own color.
      style={{ "--accent": film.accent } as CSSProperties}
    >
      <div className="max-sm:row-span-2">
        <Poster title={film.title} src={film.poster} color={film.accent} sizes="44px" decorative />
      </div>
      <div>
        <Heading className="leading-snug font-semibold">
          <Link href={`/films/${film.id}` as Route} className="tap-room hover:underline">
            {film.title}
          </Link>
        </Heading>
        <p className="text-sm text-soft">
          {film.director}, {film.year}
        </p>
        {/* How they watched it, which cut, where and who with, only when they said. This is their own page, so the line is the full one. */}
        {details && <p className="text-sm wrap-anywhere text-soft">{details}</p>}
      </div>
      <p className="max-sm:col-start-2 max-sm:row-start-2">
        {/* Only a film they did not finish can be without a rating. */}
        {log.rating === undefined ? <span className="text-sm text-soft">Did not finish</span> : <Stars rating={log.rating} />}
      </p>
      <p className="text-sm text-soft max-sm:col-start-3 max-sm:row-start-2 max-sm:text-right">{logStatus(log)}</p>
      <time
        dateTime={log.watchedOn}
        className="text-right text-sm whitespace-nowrap text-soft tabular-nums max-sm:col-start-3 max-sm:row-start-1"
      >
        {formatDay(log.watchedOn)}
      </time>
    </li>
  );
}

/** Gray boxes in the same places as the real page, so nothing jumps when it arrives. */
function ProfileLoading() {
  return (
    <div aria-busy="true" aria-label="Loading your profile">
      <div className="mt-3 h-5 w-56 max-w-[70%] rounded-button bg-raised" />
      <div className="mt-10 h-6 w-24 rounded-button bg-raised" />
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="mt-2.5 h-[60px] max-w-[760px] rounded-button bg-raised" />
      ))}
    </div>
  );
}
