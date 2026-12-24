import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, legalLink, type LegalSection } from "@/components/legal-page";
import { APP_NAME, MINIMUM_AGE } from "@/lib/config";

export const metadata: Metadata = {
  title: `Terms: ${APP_NAME}`,
  description: `The rules for using ${APP_NAME}.`,
};

// Change this by hand whenever the text below changes.
const LAST_CHANGED = "December 2026";

// A line that says what the site does must be true of the code as it is today (docs/VOICE.md, "Promises"), and the
// same as "What you can count on" (app/promises/page.tsx) and Privacy where they cover the same thing.
// A line that says what a person may do is a rule the team set. Do not add either kind without asking.

const privacy = (
  <Link href="/privacy" className={legalLink}>
    Privacy
  </Link>
);

const SECTIONS: LegalSection[] = [
  {
    heading: "Joining",
    lines: [
      { statement: `You need to be ${MINIMUM_AGE} or older.` },
      {
        statement: "Your account is yours.",
        meaning: "Sign in with Google or with an email and password. Keep the password to yourself: what’s done from your account counts as done by you.",
      },
    ],
  },
  {
    heading: "What you write",
    lines: [
      {
        // Made private or deleted, a review is gone from the next request: REVIEW_IS_PUBLIC in lib/logs/saved.ts, and nothing is cached.
        statement: "Your words stay yours.",
        meaning: (
          <>
            Publishing a review lets {APP_NAME} show it to other people, on the film’s page and on yours, and send it to the check
            described in {privacy}. Make it private or delete it and it stops being shown.
          </>
        ),
      },
      {
        // SITS_IN_THOUGHTS in lib/reviews/check/standing.ts: nothing is hidden or removed by the check.
        statement: "A review is about the film it’s under.",
        meaning: "In your own words. Text that isn’t a review of the film sits in Thoughts, and nothing is hidden for that.",
      },
      {
        statement: "What isn’t allowed.",
        meaning:
          "Threats, harassment, hatred of people for who they are, spam, another person’s private details, someone else’s writing passed off as yours, and anything illegal.",
      },
      {
        // POST /api/v1/reports (lib/reports/saved.ts), from the menu on a review and on a profile. Admins read them: lib/admin/saved.ts.
        statement: "Anyone with an account can report a review or a person.",
        meaning: "From the menu beside it. The people who run the site read the report, and the person reported isn’t told.",
      },
      {
        // removeReview in lib/admin/saved.ts sets review_removed_at and touches nothing else on the log.
        statement: "A review that breaks these can be taken down.",
        meaning: "An admin takes the words out of other people’s view. The log it belongs to stays.",
      },
      {
        // The same line as on the promises page.
        statement: "Ratings that don’t look like good faith count for less.",
        meaning: "In the Everyone score only. Your rating always shows on your own pages as you gave it.",
      },
    ],
  },
  {
    heading: "The site",
    lines: [
      {
        // The same line as on the promises page.
        statement: "Logging, scores and discussion stay free.",
        meaning: "Discussion isn’t open yet. If anything here ever costs money, it’ll be extras on top of these.",
      },
      { statement: "No third-party ads, ever." },
      {
        statement: "It comes with no guarantee.",
        meaning: `${APP_NAME} is made by four students. It can be down, lose what it keeps, or close. Download your log from Account, on your profile, whenever it matters to you.`,
      },
      {
        // docs/VOICE.md, "Required credits".
        statement: "Film data belongs to its sources.",
        meaning:
          "Film details and images come from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB. Awards and some film facts come from Wikipedia (CC BY-SA 4.0) and Wikidata.",
      },
      {
        // The same line as on the promises page.
        statement: `${APP_NAME} isn’t connected to Letterboxd.`,
        meaning: "Your Letterboxd history only comes from a file you choose. Nothing is scraped.",
      },
    ],
  },
  {
    heading: "Leaving",
    lines: [
      {
        statement: "Delete your account whenever you like.",
        meaning: <>From Account, on your profile. {privacy} says what goes with it.</>,
      },
    ],
  },
  {
    heading: "Changes",
    lines: [{ statement: "When these terms change, the date below changes." }],
  },
];

export default function TermsPage() {
  return <LegalPage title="Terms" intro={`What you agree to by using ${APP_NAME}.`} sections={SECTIONS} lastChanged={LAST_CHANGED} />;
}
