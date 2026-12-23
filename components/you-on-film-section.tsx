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
    // One quiet line, under the line about the taste story. A new person has the invitation to import above it,
    // so it carries no heading and no second way to the import screen.
    return (
      <p className="mt-1 max-w-[46ch] text-sm text-soft">
        You on film is printed from your first {CARD_MIN_FILMS} films.
      </p>
    );
  }

  return <YouOnFilm card={mine.card} still={mine.still} stillIsCard={mine.stillIsCard} standIn={mine.standIn} />;
}

/**
 * A box where the card will be, so the page does not jump when it arrives. A person whose log is too short for a
 * card gets one line there, and the box shrinks to it.
 */
export function YouOnFilmLoading() {
  return <div aria-hidden="true" className="yof-stage mt-14 rounded-button bg-raised" />;
}
