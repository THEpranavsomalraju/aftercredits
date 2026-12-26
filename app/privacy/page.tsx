import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, legalLink, type LegalLine, type LegalSection } from "@/components/legal-page";
import { APP_NAME, MINIMUM_AGE } from "@/lib/config";
import { logsKeptInAccount } from "@/lib/logs/source";
import { reviewCheckConfigured } from "@/lib/reviews/check/ask";

export const metadata: Metadata = {
  title: `Privacy: ${APP_NAME}`,
  description: `What ${APP_NAME} keeps about you, who can see it and where it goes.`,
};

// Change this by hand whenever the text below changes.
const LAST_CHANGED = "December 2026";

// EVERY LINE HERE MUST BE TRUE OF THE CODE AS IT IS TODAY (docs/VOICE.md, "Promises"). Each comment names the code
// its line was read from. Change the line when that code changes, and never add one for something not built.
// Where this page and "What you can count on" (app/promises/page.tsx) say the same thing, change both together.

/** Sign-in is Supabase's: app/join/actions.ts and components/sign-in-button.tsx hand it the email and password, or send the person to Google. Our own tables hold neither (lib/db/schema.ts), and no code reads what Google sent. The email is read from the session only to hand it back to Supabase with a password (changing one from Account, and signing in after a reset), and is shown to nobody. */
const EMAIL: LegalLine = {
  statement: "Your email address.",
  meaning:
    "It’s how you sign in, with Google or with an email and password. Supabase runs sign-in and keeps the address and the password. With Google it’s also given the name and picture on your Google account, and the site reads neither. Nobody on the site is shown your email.",
};

/** The columns of `profiles` a person can fill in: lib/profile. The picture is the table profile_pictures, made by lib/profile/picture.ts, which copies pixels and nothing else (#371). */
const PROFILE: LegalLine = {
  statement: "Your profile.",
  meaning:
    "A username, and if you add them a name, pronouns, a few lines about yourself, a link and a picture. The picture is kept as a small copy the site makes, with nothing in it about where or when it was taken.",
};

/** The columns of `logs`, and the tables saved_films, lists, list_films, favourites, double_bills, record_entries, follows and blocks (lib/db/schema.ts). A call is read under /api/v1/me/record only, by its own account. */
const LOGS: LegalLine = {
  statement: "What you log.",
  meaning:
    "Each film with its watch date, rating, review and tags, and what you say about how and where you watched it and who with. Want to watch, your lists and their notes, your favourites, your double bills, who you follow and who you’ve blocked are kept too. So are your calls, the ratings you expect to give before you watch. Nobody else can see those.",
};

/** The `reports` table, written by saveReport in lib/reports/saved.ts and read by openReports in lib/admin/saved.ts. Nothing else reads it. */
const REPORTS: LegalLine = {
  statement: "A review or a person you report.",
  meaning: "The review or person, the reason you gave, and that it came from your account. The people who run the site read it. The person reported isn’t told.",
};

/** The file is parsed in the browser (lib/letterboxd). What finds the films and what is then saved: lib/logs/account.ts, lib/lists/account.ts. The `imports` row: lib/import/recorded.ts, and what it notes of what the import added: lib/import/record-database.ts. */
const IMPORTS: LegalLine = {
  statement: "What you import.",
  meaning:
    "A Letterboxd export is read in your browser and the file itself is never sent. Titles, years and IMDb ids are sent to find each film. The films you then keep are saved like any other log, private ones included. The account notes that an import happened, when, and what it added, which is what undo reads.",
};

/** The `feedback` table (lib/feedback/saved.ts): the words, the kind, the page's address and who sent it. Only /admin/feedback reads it. */
const REPORTED: LegalLine = {
  statement: "What you send with “Report a problem”.",
  meaning: "Your words, with your username and the address of the page you sent them from. Only the people who run the site read them.",
};

/** The Supabase session cookies (lib/supabase/server.ts), HAS_USERNAME_COOKIE and HIDE_SCORES_COOKIE (lib/config.ts). The draft: lib/logs/draft.ts. The thanks: lib/responses/store.ts. */
const IN_BROWSER: LegalLine = {
  statement: "A few things stay in the browser you use.",
  meaning:
    "Cookies keep you signed in, and remember that you have a username and whether you asked to hide scores. A log you’ve started and not saved, and whether you thanked a review or said “Not for me”, are kept in this browser and nowhere else.",
};

/** No analytics or advertising package is installed (package.json), and no page loads a script from another site. */
const NO_TRACKING: LegalLine = {
  statement: "No third-party ads, ever.",
  meaning: "No analytics or tracking scripts run on the site either.",
};

/** Hosting: CONTRIBUTING.md, "Deploying", and .env.example. */
const WHERE: LegalLine = {
  statement: "In a Postgres database run by Supabase.",
  meaning: "The site itself runs on Vercel. Both handle every request, so both see the network address it comes from.",
};

/** lib/limits/who.ts: the key is a keyed hash, and the rate_limits table holds nothing else about a person. The email is the one typed into "Forgot password?" (askForResetLink in app/join/actions.ts), whether or not it has an account. */
const LIMITS: LegalLine = {
  statement: "Requests are counted, to stop floods of them.",
  meaning: "The count is kept against a scrambled form of your account id, or of your network address when you aren’t signed in, and of an email typed into “Forgot password?”. None of them is stored as it is.",
};

/** visitorPagePath in lib/auth/paths.ts, lib/people/public.ts, favouritesForVisitors, listsForVisitors. The picture: pictureForVisitors in lib/profile/picture-saved.ts. "The latest films" are PROFILE_RECENT_LOGS logs. The request for search engines: proxy.ts and app/visitor/layout.tsx. The switch: PERSON_IS_PUBLIC in lib/people/readable.ts (#321). */
const ANYONE: LegalLine = {
  statement: "Anyone with the link to your page, signed in or not.",
  meaning:
    "Your name, username, picture, pronouns, what you wrote about yourself and your link. Your favourites, the latest films you logged with their ratings, the reviews you published and any list you’ve made public. People’s pages ask search engines not to list them. “Hide my profile from people without an account”, in Account, takes all of it away from anyone who isn’t signed in.",
};

/** PUBLIC_LOG_COLUMNS in lib/people/profile.ts, and lib/people/shared.ts for "You and them". */
const SIGNED_IN: LegalLine = {
  statement: "People with an account.",
  meaning:
    "The rest of your log as well: each film that isn’t marked “Only you can see this”, with its watch date and rating. On your page they also see the films you’ve both rated, side by side.",
};

/** What no query gives another person: docs/PROJECT.md, "What a reader is never sent". Follows: lib/people/follows.ts. */
const ONLY_YOU: LegalLine = {
  statement: "Only you.",
  meaning:
    "Any log marked “Only you can see this”, a private review, your tags, how and where you watched a film and who with, Want to watch, a list you haven’t made public, who you follow and who you’ve blocked. Nobody is shown who follows them, as names or as a number.",
};

/**
 * personCanBeReadBy in lib/people/readable.ts and mayRead in lib/reviews/saved.ts, in both directions. Signed
 * out there is no account for a block to apply to: PERSON_IS_PUBLIC in the same file. The list: lib/people/blocks.ts.
 */
const BLOCKED: LegalLine = {
  statement: "Someone you’ve blocked.",
  meaning:
    "While they’re signed in they can’t open your page, your reviews or your lists, and you can’t open theirs. Neither of you follows the other. Signed out, they see what anyone with the link sees. They aren’t told.",
};

/** countedRatings in lib/logs/saved.ts. The same line as PRIVATE_LOG_IN_ACCOUNT on the promises page. */
const PRIVATE_RATING: LegalLine = {
  statement: "A private rating still counts.",
  meaning: "It goes into the film’s Everyone score as one number with no name on it.",
};

/** Whoever holds the database's address can read it (.env.example). Admins: lib/admin. */
const WHO_RUNS_IT: LegalLine = {
  statement: "The people who run the site.",
  meaning: `${APP_NAME} is made by four students. They run the database, so they’re able to read what’s in it.`,
};

/** docs/PROJECT.md, "Security and privacy". */
const NEVER_SOLD: LegalLine = {
  statement: "Your taste data is never sold.",
  meaning: "Nothing else about you is either, and with no ads there’s no advertiser to hand it to.",
};

/**
 * On a copy where the review check runs. What is sent is reviewCheckMessage in lib/reviews/check/prompt.ts: the
 * words, the title and the year, and nothing else. Only a public review is sent: checkWaitingOf and catchUp in
 * lib/reviews/check/run.ts. What is kept is the review_checks table, and a hidden review's row is deleted
 * (forgetCheck, forgetHidden, forgetHiddenOf). The same thing as REVIEW_CHECK on the promises page.
 */
const SENT_TO_ANTHROPIC: LegalLine = {
  statement: "A public review is sent to Anthropic, to check it’s a review of the film.",
  meaning: (
    <>
      The review’s text goes to Anthropic’s Claude with the film’s title and year, once it’s public, and again when its words or the
      check’s questions change.
      Nothing else is sent: not your name, username, rating or any date. A private review is never sent. The answers, with the
      few words of your review each one points to, are kept with your log, and deleted if the review is made private.{" "}
      <Link href="/promises#review-check" className={legalLink}>
        What the check decides
      </Link>
    </>
  ),
};

/** Film search and the import's lookups go from our server: lib/tmdb/client.ts. The reveal draws posters straight from TMDB: lib/reveal/scene.ts, components/lens-stage.tsx. Awards and facts: lib/awards, lib/wikidata. */
const FILM_LOOKUPS: LegalLine = {
  statement: "Film lookups go to TMDB.",
  meaning:
    "What you type into film search, and the titles, years and IMDb ids from an import, are sent to TMDB by the site’s server, with nothing that says who you are. Some posters are loaded by your browser straight from TMDB, which sees your network address as any site does. Wikipedia and Wikidata are asked about films, never about you.",
};

/** components/download-data.tsx and lib/export/build.ts: built in the browser from the log, Want to watch, the lists, the favourites, the double bills and the calls. */
const DOWNLOAD: LegalLine = {
  statement: "Download everything you’ve put in.",
  meaning: "One zip from Account, on your profile: your log and reviews, Want to watch, your lists, your favourites, your double bills and your calls, private ones included. It’s made in your browser.",
};

/** lib/auth/delete-account.ts and the "on delete" rules in db/migrations. The same thing as ACCOUNT_CAN_BE_DELETED on the promises page. */
const DELETE: LegalLine = {
  statement: "Delete your account.",
  meaning:
    "From Account, on your profile, once you have a username. Your sign-in, profile, log, reviews, imports, follows and blocks are deleted together, with Want to watch, your lists, your favourites, your double bills and your calls, and anything you sent with “Report a problem”. Your ratings stop counting. Reports you made, or that are about you, stay with no account attached. What a browser keeps stays there until you clear its data.",
};

const AGE: LegalLine = { statement: `You need to be ${MINIMUM_AGE} or older to join.` };

export default function PrivacyPage() {
  // On a laptop or a preview with no database, the browser keeps everything and no account holds a log.
  const inAccount = logsKeptInAccount();

  const sections: LegalSection[] = [
    { heading: "What’s kept", lines: [EMAIL, PROFILE, LOGS, IMPORTS, REPORTS, REPORTED, IN_BROWSER, NO_TRACKING] },
    { heading: "Where it’s kept", lines: [WHERE, LIMITS] },
    { heading: "Who can see what", lines: [ANYONE, SIGNED_IN, BLOCKED, ONLY_YOU, PRIVATE_RATING, WHO_RUNS_IT] },
    { heading: "What leaves the site", lines: [NEVER_SOLD, ...(reviewCheckConfigured() ? [SENT_TO_ANTHROPIC] : []), FILM_LOOKUPS] },
    { heading: "Yours to take or delete", lines: [DOWNLOAD, DELETE] },
    { heading: "Age", lines: [AGE] },
  ];

  return (
    <LegalPage
      title="Privacy"
      intro={
        inAccount
          ? `What ${APP_NAME} keeps about you, who can see it and where it goes. Each line is true of the site as it runs today.`
          : "This copy of the site has no database, so what you log is kept in this browser and nowhere else. The rest of this page is about the site with accounts."
      }
      sections={sections}
      lastChanged={LAST_CHANGED}
    />
  );
}
