import type { Metadata } from "next";
import Link from "next/link";
import { APP_NAME } from "@/lib/config";

export const metadata: Metadata = {
  title: `What you can count on: ${APP_NAME}`,
  description: `The promises ${APP_NAME} makes about ads, price, private logs and your Letterboxd data, and what is not built yet.`,
};

// Change this by hand whenever the text below changes.
const LAST_CHANGED = "December 2026";

type Commitment = { statement: string; meaning: string };

// Every line here must be true today or already decided in docs/PROJECT.md.
// Do not add one that is neither.
const PROMISES: Commitment[] = [
  {
    statement: "No third-party ads, ever.",
    meaning: "Nobody else’s advertising appears on any page, and that will not change.",
  },
  {
    statement: "Logging, scores and forums stay free.",
    meaning:
      "Keeping a log, seeing the scores on a film and taking part in forums will not cost money. Forums are not open yet, and will be free when they are. If we ever charge, it will be for extras on top of these.",
  },
  {
    statement: "A private log stays private.",
    meaning:
      "When you mark a log “Only you can see this”, its rating and review are never shown to anyone else. It still shapes your own Your taste score.",
  },
  {
    statement: "Your Letterboxd data only ever comes from a file you upload.",
    meaning:
      "We do not scrape. The only way your history gets here is the export file you download yourself and hand to us. Once it is here, those films are in your log like any film you log here.",
  },
  {
    statement: "You decide whether the reviews you bring with you are published.",
    meaning:
      "When you bring your films from another place, you choose once: publish your reviews, or keep them private for now. Private is what you get if you choose nothing. Afterwards you can publish or make private any one of them, or publish all the private ones at once. Bringing your films never tells anyone and never shows up as something new.",
  },
  {
    statement: "You can download everything you have put in.",
    meaning:
      "A button on your profile gives you one zip file: your log and reviews, Want to watch and your lists, as plain files other tools can read. Your private logs and private reviews are in it, because it is yours. It is put together in your browser, from the browser you press it in, the only place your log, Want to watch and your lists are kept for now.",
  },
  {
    statement: "You can put your download back.",
    meaning:
      "Choose that zip file on the import screen and every log comes back as it was: its date, rating, what you wrote, its details, and whether you had published it, along with Want to watch and your lists. Nothing is kept until you say so. For now it all comes back to the browser you do it in.",
  },
];

const NOT_BUILT_YET: Commitment[] = [
  {
    statement: "Delete your account.",
    meaning: "Planned. There is no way to do this on the site today.",
  },
];

// A public page: signed-out visitors can read it (see lib/auth/paths.ts).
export default function PromisesPage() {
  return (
    <main className="mx-auto w-full max-w-[60ch] flex-1 px-4 py-11">
      <p className="text-xl font-bold tracking-tight">
        <Link href="/" className="tap-room hover:underline">
          {APP_NAME}
        </Link>
      </p>

      <h1 className="mt-10 text-4xl leading-tight font-bold tracking-tight text-balance">What you can count on</h1>
      <p className="mt-4 text-soft">Each line here is true today, or a rule we have already set for ourselves.</p>

      <PromiseList promises={PROMISES} />

      <h2 className="mt-14 text-xl leading-tight font-semibold">Not built yet</h2>
      <p className="mt-2 text-soft">This one is a plan, not a fact. It does not exist today.</p>
      <PromiseList promises={NOT_BUILT_YET} />

      <h2 className="mt-14 text-xl leading-tight font-semibold">Who makes it</h2>
      <p className="mt-2 text-soft">{APP_NAME} is made by four students.</p>

      <p className="mt-14 border-t border-line pt-4 text-sm text-soft">Last changed: {LAST_CHANGED}</p>
    </main>
  );
}

function PromiseList({ promises }: { promises: Commitment[] }) {
  return (
    <ul className="mt-7 flex flex-col gap-6">
      {promises.map(({ statement, meaning }) => (
        <li key={statement}>
          <p className="font-semibold">{statement}</p>
          <p className="mt-1 text-soft">{meaning}</p>
        </li>
      ))}
    </ul>
  );
}
