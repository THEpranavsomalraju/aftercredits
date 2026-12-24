import { MeOnFilm } from "@/components/me-on-film";
import { getMyCard } from "@/lib/card/source";
import { CARD_MIN_FILMS } from "@/lib/config";

/**
 * "You on film" on the person's own profile: the "Me on film" button that opens their card, or one line when the
 * log is still too short for one. The card is worked out on the server from the logs in their account
 * (lib/card/source.ts).
 */
export async function YouOnFilmSection() {
  const mine = await getMyCard();
  if (!mine) return null;

  if (!mine.card) {
    // The made-up log is short, and it is not theirs to be told about.
    if (mine.standIn) return null;
    // One quiet line where the button will be. A new person has the invitation to import beside it, so it
    // carries no heading and no second way to the import screen.
    return (
      // Down the side column it is as tall as the button it stands in for, and as the box that stood in for both.
      <p className="max-w-[46ch] text-sm text-soft lg:flex lg:min-h-11 lg:items-center">
        You on film is printed from your first {CARD_MIN_FILMS} films.
      </p>
    );
  }

  return <MeOnFilm card={mine.card} still={mine.still} stillIsCard={mine.stillIsCard} standIn={mine.standIn} owner={mine.owner} />;
}

/** A box where the button will be, so the links beside it do not jump when it arrives. */
export function YouOnFilmLoading() {
  return <div aria-hidden="true" className="h-11 w-[124px] rounded-button bg-raised" />;
}
