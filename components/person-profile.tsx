import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { FavouritesOf } from "@/components/favourites-section";
import { PersonActions } from "@/components/person-actions";
import { PersonOnFilm } from "@/components/person-on-film";
import { ProfileIdentity } from "@/components/profile-parts";
import { tooManyLine } from "@/lib/api/answers";
import { cardForVisitor } from "@/lib/card/visitor";
import { favouritesOf } from "@/lib/favourites/database";
import type { Favourite } from "@/lib/favourites/model";
import { formatFilmCount } from "@/lib/format";
import type { PersonFound } from "@/lib/people/profile";
import { getPersonFor } from "@/lib/people/source";

/** What a screen of someone's profile is handed: who they are, who is reading, and their favourites. */
export type PersonOnPage = PersonFound & { readerId: string; favourites: Favourite[] };

type PersonProfileProps = {
  /** The username in the address. It can be anything. */
  username: string;
  /** The screen beside the side column: the sections, or the whole log. */
  children: (person: PersonOnPage) => ReactNode;
};

/**
 * Someone else's profile: the same two columns as a person's own (app/(app)/profile/layout.tsx), without the
 * owner's controls. The side column has who they are, how many films they logged when they show their counts,
 * "Follow" and the menu, "<Name> on film" when they have a card others may open, and their favourites. Beside it
 * is one screen: the sections, the whole log, everything the reader and they both rated, or one of their lists.
 *
 * Whether the reader may be shown this person is decided on the server, by getPersonFor. Everyone who may not
 * gets the same not-found page. A person who opens their own username goes to their own profile.
 */
export async function PersonProfile({ username, children }: PersonProfileProps) {
  const read = await getPersonFor(username);
  if (read === null) notFound();
  if ("waitSeconds" in read) return <TooMany waitSeconds={read.waitSeconds} />;
  if (read.yours) redirect("/profile");

  const { person, following, readerId } = read;
  // The rule is asked again with the favourites. Null is a block made since the line above.
  // Their card is read with them, so the button under "Follow" is there from the start or not at all.
  const [favourites, card] = await Promise.all([favouritesOf(person.username, readerId), cardForVisitor(readerId, person.username)]);
  if (favourites === null) notFound();

  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 pt-7 pb-16 lg:grid lg:grid-cols-[248px_minmax(0,1fr)] lg:items-start lg:gap-x-14">
      <div className="profile-side">
        <ProfileIdentity person={person}>
          {person.filmsLogged !== null && person.filmsLogged > 0 && (
            <p className="mt-2.5 text-soft tabular-nums">{formatFilmCount(person.filmsLogged)} logged</p>
          )}
          <PersonActions account={readerId} username={person.username} following={following} />
          {card && <PersonOnFilm card={card} />}
        </ProfileIdentity>
        <FavouritesOf favourites={favourites} place="side" />
      </div>
      {/* The first thing in the column starts level with the person's mark. */}
      <div className="min-w-0 max-lg:mt-9 lg:*:first:mt-0 max-lg:*:first:mt-0">{children({ ...read, favourites })}</div>
    </main>
  );
}

/** Shown in place of a profile to a reader who opened too many in a short time. */
function TooMany({ waitSeconds }: { waitSeconds: number }) {
  return (
    <main className="mx-auto flex w-full max-w-[1120px] flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
      <p className="max-w-[46ch] text-soft">{tooManyLine(waitSeconds)}</p>
    </main>
  );
}

/** Gray boxes in the same places as the real page, so nothing jumps when it arrives. */
export function PersonLoading() {
  return (
    <main
      aria-busy="true"
      aria-label="Loading this profile"
      className="mx-auto w-full max-w-[1120px] px-4 pt-7 pb-16 lg:grid lg:grid-cols-[248px_minmax(0,1fr)] lg:items-start lg:gap-x-14"
    >
      <div className="flex items-start gap-3.5 lg:flex-col lg:gap-4">
        <div className="size-[46px] shrink-0 rounded-full bg-raised" />
        <div className="grid gap-2">
          <div className="h-9 w-44 rounded-button bg-raised" />
          <div className="h-5 w-28 rounded-button bg-raised" />
        </div>
      </div>
      <div className="max-lg:mt-9">
        <div className="h-7 w-44 rounded-button bg-raised" />
        <div className="mt-3.5 h-[240px] rounded-button bg-raised" />
      </div>
    </main>
  );
}
