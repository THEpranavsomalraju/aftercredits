import Link from "next/link";
import { YouOnFilm } from "@/components/you-on-film";
import { getMyCard } from "@/lib/card/source";
import { CARD_MIN_FILMS } from "@/lib/config";

/**
 * "You on film" on the person's own profile: the card printed from their log, or one line when the log is still
 * too short for one. It is worked out on the server from the logs in their account (lib/card/source.ts).
 */
export async function YouOnFilmSection() {
  const mine = await getMyCard();
  if (!mine) return null;

  if (!mine.card) {
    // The made-up log is short, and it is not theirs to be told about.
    if (mine.standIn) return null;
    return (
      <section aria-labelledby="yof-soon" className="mt-14 max-w-[760px]">
        <h2 id="yof-soon" className="text-xl leading-tight font-semibold">
          You on film
        </h2>
        <p className="mt-2 max-w-[52ch] text-soft">
          Printed from your first {CARD_MIN_FILMS} films.{" "}
          <Link href="/import" className="tap-room text-ink underline decoration-line underline-offset-4">
            Import your films
          </Link>
        </p>
      </section>
    );
  }

  return <YouOnFilm card={mine.card} still={mine.still} stillIsCard={mine.stillIsCard} standIn={mine.standIn} />;
}

/** A box where the card will be, so the page does not jump when it arrives. */
export function YouOnFilmLoading() {
  return <div aria-hidden="true" className="yof-stage mt-14 rounded-button bg-raised" />;
}
