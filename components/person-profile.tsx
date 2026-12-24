import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { buttonClass } from "@/components/button";
import { CardOrLine } from "@/components/card-did-not-draw";
import { FavouritesOf } from "@/components/favourites-section";
import { PersonActions } from "@/components/person-actions";
import { PersonOnFilm } from "@/components/person-on-film";
import { ProfileIdentity, type ProfileIdentityDetails } from "@/components/profile-parts";
import { tooManyLine } from "@/lib/api/answers";
import { joinAddress } from "@/lib/auth/paths";
import { cardForVisitor } from "@/lib/card/visitor";
import { favouritesForVisitors, favouritesOf } from "@/lib/favourites/database";
import type { Favourite } from "@/lib/favourites/model";
import { formatFilmCount } from "@/lib/format";
import type { PersonFound } from "@/lib/people/profile";
import type { PersonForVisitors } from "@/lib/people/public";
import { personAddress } from "@/lib/people/shown";
import { getPersonFor, getPersonForVisitors } from "@/lib/people/source";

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
    <PersonColumns
      person={person}
      favourites={favourites}
      under={
        <>
          {person.filmsLogged !== null && person.filmsLogged > 0 && (
            <p className="mt-2.5 text-soft tabular-nums">{formatFilmCount(person.filmsLogged)} logged</p>
          )}
          <PersonActions account={readerId} username={person.username} name={person.displayName} following={following} />
          {card && (
            <CardOrLine className="mt-2">
              <PersonOnFilm card={card} />
            </CardOrLine>
          )}
        </>
      }
    >
      {children({ ...read, favourites })}
    </PersonColumns>
  );
}

/** What a screen of someone's public page is handed: who they are and their favourites. There is no reader. */
export type PersonForVisitorsOnPage = { person: PersonForVisitors; favourites: Favourite[] };

type PersonForVisitorsProfileProps = {
  /** The username in the address. It can be anything. */
  username: string;
  /** The screen beside the side column: the sections, or one of their public lists. */
  children: (person: PersonForVisitorsOnPage) => ReactNode;
};

/**
 * The public parts of someone's profile, for a visitor who is not signed in (#297): the same two columns, with
 * who they are, "Follow" and their favourites in the side column. There is no count of films, no menu and no
 * card. "Follow" is a link: it leads to sign-in and back to this page, where the real button is.
 *
 * Nothing here reads who is asking: there is nobody. Everyone gets the same page, and a username nobody has
 * gets the same not-found as a person who has not chosen one.
 */
export async function PersonForVisitorsProfile({ username, children }: PersonForVisitorsProfileProps) {
  const read = await getPersonForVisitors(username);
  if (read === null) notFound();
  if ("waitSeconds" in read) return <TooMany waitSeconds={read.waitSeconds} />;

  const { person } = read;
  const favourites = await favouritesForVisitors(person.username);
  if (favourites === null) notFound();

  return (
    <PersonColumns
      person={person}
      favourites={favourites}
      visitor
      under={
        <div className="mt-4 flex">
          <Link href={joinAddress(personAddress(person.username))} prefetch={false} className={`${buttonClass("white")} min-w-[118px] lg:flex-1`}>
            Follow
            {/* The name is read out but not shown, as on the button a signed-in reader has. */}
            <span className="sr-only">&nbsp;{person.username}</span>
          </Link>
        </div>
      }
    >
      {children({ person, favourites })}
    </PersonColumns>
  );
}

type PersonColumnsProps = {
  person: ProfileIdentityDetails;
  favourites: Favourite[];
  /** What comes under who they are in the side column: the count and the controls. */
  under: ReactNode;
  /** True on the public page, where a film's page cannot be opened, so no poster is a link. */
  visitor?: boolean;
  children: ReactNode;
};

/** The two columns of someone else's profile, for a signed-in reader and for a visitor alike. */
function PersonColumns({ person, favourites, under, visitor = false, children }: PersonColumnsProps) {
  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 pt-7 pb-16 lg:grid lg:grid-cols-[248px_minmax(0,1fr)] lg:items-start lg:gap-x-14">
      <div className="profile-side">
        <ProfileIdentity person={person}>{under}</ProfileIdentity>
        <FavouritesOf favourites={favourites} place="side" linked={!visitor} />
      </div>
      {/* The first thing in the column starts level with the person's mark. */}
      <div className="min-w-0 max-lg:mt-9 lg:*:first:mt-0 max-lg:*:first:mt-0">{children}</div>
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
