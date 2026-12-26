import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter } from "@/components/site-footer";
import { APP_NAME, TASTE_SCORE_SHOWN } from "@/lib/config";
import { logsKeptInAccount } from "@/lib/logs/source";
import { reviewCheckConfigured } from "@/lib/reviews/check/ask";

export const metadata: Metadata = {
  title: `What you can count on: ${APP_NAME}`,
  description: `What ${APP_NAME} promises about ads, price, private logs and your data.`,
};

// Change this by hand whenever the text below changes.
const LAST_CHANGED = "December 2026";

/** `meaning` is left out when the statement says it all. `id` is for a line another screen links to. */
type Commitment = { id?: string; statement: string; meaning?: string };

// Every line here must be true today or already decided in docs/PROJECT.md.
// Do not add one that is neither.
const FROM_A_FILE = "Your Letterboxd history only comes from a file you choose.";
const FILE_READ_HERE = "Nothing is scraped. Your export is read in your browser, and the file itself is never sent.";

/** The promise about an imported file, where the browser keeps the log: only what finds each film is sent. */
const LETTERBOXD_FILE: Commitment = {
  statement: FROM_A_FILE,
  meaning: `${FILE_READ_HERE} Only film titles, years and IMDb ids are, to find each film.`,
};

/** The same promise where the account keeps the log: the logs and the lists a person keeps are sent to it (lib/logs/account.ts, lib/lists/account.ts). */
const LETTERBOXD_FILE_IN_ACCOUNT: Commitment = {
  statement: FROM_A_FILE,
  meaning: `${FILE_READ_HERE} To find each film, only titles, years and IMDb ids are sent. When you keep the films, each one’s rating, watch date, review and tags are saved to your account, private ones included. Films for Want to watch are saved there too, and so are the lists you keep, with their notes.`,
};

const STAYS_PRIVATE = "A private log stays private.";
// True only while the site makes that score. The sentence comes back with it.
const PRIVATE_IN_YOUR_TASTE = TASTE_SCORE_SHOWN ? " It counts toward your own Your taste score and nobody else’s." : "";

/** The promise about a private log, where the browser keeps the log: nothing in it reaches a score. */
const PRIVATE_LOG: Commitment = {
  statement: STAYS_PRIVATE,
  meaning: `Mark a log “Only you can see this” and its rating and review are never shown to anyone else, and never count toward the Everyone score.${PRIVATE_IN_YOUR_TASTE}`,
};

/** The same promise where the account keeps the log: the rating is one of the film's counted ratings (countedRatings in lib/logs/saved.ts). */
const PRIVATE_LOG_IN_ACCOUNT: Commitment = {
  statement: STAYS_PRIVATE,
  meaning: `Mark a log “Only you can see this” and its rating and review are never shown to anyone else. The rating still counts toward the film’s Everyone score, as one number with no name on it.${PRIVATE_IN_YOUR_TASTE}`,
};

/** In place of a promise where the account keeps the log. */
const IN_ACCOUNT = new Map([
  [LETTERBOXD_FILE, LETTERBOXD_FILE_IN_ACCOUNT],
  [PRIVATE_LOG, PRIVATE_LOG_IN_ACCOUNT],
]);

const PROMISES: Commitment[] = [
  { statement: "No third-party ads, ever." },
  {
    statement: "Reviews aren’t a popularity contest.",
    meaning:
      "No public like counts, and nothing is ordered by popularity. Reviews of a film come from people you follow first, then from everyone else, the latest watch date first in each.",
  },
  {
    statement: "Logging, scores and discussion stay free.",
    meaning: "Discussion isn’t open yet. If anything here ever costs money, it’ll be extras on top of these.",
  },
  PRIVATE_LOG,
  {
    statement: "Ratings that don’t look like good faith count for less.",
    meaning:
      "In the Everyone score only. Your rating always shows on your own pages as you gave it. How it’s worked out isn’t published.",
  },
  LETTERBOXD_FILE,
  {
    statement: "You decide whether imported reviews are published.",
    meaning:
      "You choose once, when you import: publish them, or keep them private. Private is what you get if you choose nothing. After that you can publish or make private any one of them, or publish every private one at once. Importing never tells anyone and never shows up as something new.",
  },
  {
    statement: "You can download everything you’ve put in.",
    meaning:
      "One zip from Account, on your profile: your log and reviews, Want to watch, your lists, your favourites, your double bills and your calls, as plain files other tools can read. Private logs and private reviews are in it.",
  },
  {
    statement: "You can put your download back.",
    meaning:
      "Import that zip and every log comes back as it was: its date, rating, what you wrote, its details and whether it was published, with Want to watch and your lists.",
  },
];

/**
 * On a copy where the review check runs (#44): it has a database and a key for the model. What is sent is
 * reviewCheckMessage in lib/reviews/check/prompt.ts, which takes the words, the title and the year and nothing
 * else. Only a public review is sent: checkWaitingOf in lib/reviews/check/run.ts. The three questions and the
 * tabs are SITS_IN_THOUGHTS in lib/reviews/check/standing.ts, and the appeal is lib/reviews/check/appeals.ts.
 * The last sentence is REVIEW_SAYS_NOT_WATCHED in lib/logs/saved.ts.
 */
const REVIEW_CHECK: Commitment = {
  id: "review-check",
  statement: "An automated check sorts what’s written about a film into Reviews and Thoughts.",
  meaning:
    "A model made by Anthropic reads each public review when it’s published or edited, with the film’s title and year. It answers three questions: does the text refer to the film, does it say what the writer thought or felt, does it point to something in the film. Three yeses is a review. Anything else is in Thoughts, and nothing is hidden or removed. It never sees the rating, who wrote it or a private review, and it never judges how good the writing is. If yours is in Thoughts you can say it’s a review, and a person decides. A rating whose review says the film wasn’t watched is left out of the Everyone score, unless its writer says they watched it.",
};

/**
 * On a copy with accounts and a database: what a visitor with no account is shown of a person (#297). True of
 * visitorPagePath in lib/auth/paths.ts, which names the only two addresses of a person the sign-in gate opens,
 * and of lib/people/public.ts, favouritesForVisitors in lib/favourites/database.ts and listsForVisitors in
 * lib/lists/public.ts, which are everything those pages read. "The latest films" are PROFILE_RECENT_LOGS logs
 * with a watch day, each with its rating. Lists are all "only me" until a screen lets a person change that.
 * The switch is HideFromVisitorsSwitch on the Account page (#321). It sets profiles.hidden_from_visitors, and
 * PERSON_IS_PUBLIC in lib/people/readable.ts, which every one of those reads carries, then finds nobody.
 * The picture (#371) is read by pictureForVisitors in lib/profile/picture-saved.ts, under that same rule.
 */
const PUBLIC_PARTS: Commitment = {
  id: "public-parts",
  statement: "Part of your profile can be seen without an account, unless you turn that off.",
  meaning:
    "Anyone with the link to your page sees your name, username, picture and what you wrote about yourself, your favourites, the latest films you logged with their ratings, the reviews you published and any list you’ve made public. Nothing marked “Only you can see this” and no private review is among them. The rest of your log needs an account to open. “Hide my profile from people without an account”, in Account, takes all of it away from them: your page then opens only for people who are signed in.",
};

// Where a person's log is kept depends on the copy of the site: see logsKeptInAccount in lib/logs/source.ts and
// createMyLogs in lib/logs/store.ts. Each set of lines below is true of one of the two.

/** On a copy with accounts and a database. A statement that says it all. Want to watch is kept where the log is: createMySaved in lib/saved/store.ts. */
const LOG_IN_ACCOUNT: Commitment = { statement: "Your log and Want to watch are kept in your account." };

/** On that copy, what deleting an account does. True of lib/auth/delete-account.ts and the "on delete" rules in db/migrations. */
const ACCOUNT_CAN_BE_DELETED: Commitment = {
  statement: "You can delete your account.",
  meaning:
    "Do it from Account, on your profile, once you have a username. Your profile, log, reviews, imports, follows and blocks are deleted, with any Want to watch, lists, favourites, double bills and calls your account holds, and anything you sent with “Report a problem”. Your ratings stop counting. Reports you made, or that are about you, stay with no account attached. What a browser keeps stays there until you clear its data.",
};

/**
 * On that copy, where the lists are kept and who reads them. True of createMyLists in lib/lists/store.ts and of
 * addList in lib/lists/database.ts: every list is made `only_me`, and no screen changes that.
 */
const LISTS_IN_ACCOUNT: Commitment = { statement: "Your lists are kept in your account.", meaning: "Nobody else can read them." };

/**
 * On that copy, who reads a call. True of app/api/v1/me/record: the only routes that read or write record_entries,
 * each by the account that is signed in, and no page of another person's asks for them.
 */
const CALLS_IN_ACCOUNT: Commitment = {
  statement: "Your calls are yours alone.",
  meaning: "The rating you expect to give a film before you watch it is kept in your account. Nobody else can see it.",
};

/**
 * On that copy, what happens to the log a browser kept before. True of lib/logs/left-here.ts and lib/logs/mover.ts:
 * `count` gives out a count and the newest watch day, the logs are read and sent only after "Add them to my account",
 * and deleted only after "Delete the copy", and then only the ones the account holds.
 */
const LOG_LEFT_IN_BROWSER: Commitment = {
  statement: "A log a browser kept is moved only when you say so.",
  meaning:
    "Films logged before accounts kept them are still in the browser that logged them. Account, on your profile, and the import page count them and read the newest watch date, and show nothing else. They’re added to your account only if you say they’re yours. The browser’s copy is deleted only if you then say so, and only what your account holds.",
};

/** On a copy with no database, where the browser keeps everything. */
const LOG_IN_BROWSER: Commitment = {
  statement: "Your log on a server.",
  meaning:
    "Planned. Today your log, Want to watch and lists are kept in the browser you use and nowhere else. Clear its data and they’re gone, unless you’ve downloaded them.",
};

/** On that copy an account is only a sign-in, and nothing there can delete it. */
const DELETE_ACCOUNT: Commitment = {
  statement: "Delete your account.",
  meaning: "Planned. There’s no way to do it on the site today.",
};

// A public page: signed-out visitors can read it (see lib/auth/paths.ts).
export default function PromisesPage() {
  const inAccount = logsKeptInAccount();
  const promises = inAccount
    ? [...PROMISES.map((promise) => IN_ACCOUNT.get(promise) ?? promise), ...(reviewCheckConfigured() ? [REVIEW_CHECK] : []), PUBLIC_PARTS, LOG_IN_ACCOUNT, LISTS_IN_ACCOUNT, CALLS_IN_ACCOUNT, LOG_LEFT_IN_BROWSER, ACCOUNT_CAN_BE_DELETED]
    : PROMISES;
  // With accounts and a database, everything this page once called planned is built, so that part is left out.
  const notBuiltYet = inAccount ? [] : [LOG_IN_BROWSER, DELETE_ACCOUNT];

  return (
    <>
      <main className="mx-auto w-full max-w-[60ch] flex-1 px-4 pt-11 pb-14">
        <p className="text-xl font-bold tracking-tight">
          <Link href="/" className="tap-room hover:underline">
            {APP_NAME}
          </Link>
        </p>

        <h1 className="mt-10 text-4xl leading-tight font-bold tracking-tight text-balance">What you can count on</h1>
        <p className="mt-4 text-soft">
          Each line here is true today, or a rule already set.{notBuiltYet.length > 0 && " What isn’t built yet says so."}
        </p>

        <PromiseList promises={promises} />

        {notBuiltYet.length > 0 && (
          <>
            <h2 className="mt-14 text-xl leading-tight font-semibold">Not built yet</h2>
            <p className="mt-2 text-soft">None of these exist today.</p>
            <PromiseList promises={notBuiltYet} />
          </>
        )}

        <h2 className="mt-14 text-xl leading-tight font-semibold">Who makes it</h2>
        <p className="mt-2 text-soft">{APP_NAME} is made by four students.</p>

        <p className="mt-14 text-sm text-soft">Last changed: {LAST_CHANGED}</p>
      </main>
      <SiteFooter narrow />
    </>
  );
}

function PromiseList({ promises }: { promises: Commitment[] }) {
  return (
    <ul className="mt-7 flex flex-col gap-6">
      {promises.map(({ id, statement, meaning }) => (
        <li key={statement} id={id} className="scroll-mt-6">
          <p className="font-semibold">{statement}</p>
          {meaning && <p className="mt-1 text-soft">{meaning}</p>}
        </li>
      ))}
    </ul>
  );
}
