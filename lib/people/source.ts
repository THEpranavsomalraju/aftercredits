import { connection } from "next/server";
import { cache } from "react";
import { requireUser } from "@/lib/auth/session";
import { databaseConfigured, logDatabaseFailure } from "@/lib/db";
import { EVERYONE_ON_PEOPLE_SHOWN, HOME_FRIENDS_SHOWN } from "@/lib/config";
import { demoFollowing, demoMatches } from "@/lib/demo/people";
import { demoReviews } from "@/lib/demo/reviews";
import { isLiveSite } from "@/lib/env";
import { getDevFilms } from "@/lib/films/dev";
import type { Film } from "@/lib/films/types";
import { overLimit } from "@/lib/limits";
import { openingLine } from "@/lib/reviews";
import { listBlocks } from "./blocks";
import { everyoneFor } from "./everyone";
import { listFollowing } from "./follows";
import { latelyFor, writtenThisWeek, type LatelyPage } from "./lately";
import { personFor, type PersonFound } from "./profile";
import { personForVisitors, type PersonForVisitors } from "./public";
import type { Reader } from "./reader";
import type { Blocked } from "./wire";
import { personSchema, type FoundPerson, type PersonNamed, type ThroughFilm, type Watch } from "./shown";
import { throughFilmsFor } from "./through-film";

/** Who is signed in and who they follow, where follows are kept in the database. Null when nobody is signed in. */
async function savedFollowing(): Promise<{ person: string; usernames: string[] } | null> {
  // Next.js can draw a page before anybody opens it, for a link on screen. It never goes past this line then,
  // so who is reading is only ever asked for a person who opened the page.
  await connection();
  const user = await requireUser();
  if (user instanceof Response) return null;
  return { person: user.id, usernames: (await listFollowing(user.id)).map((followed) => followed.username) };
}

/**
 * Who the signed-in person follows and whose taste is close to theirs. Reviews and people are
 * put in order by this and by nothing else.
 *
 * With a database it is who the person really follows (lib/people/follows.ts). Matches are not stored yet (#51),
 * so there are none. When the database does not answer there is no reader, and everything is newest first.
 *
 * On a copy with no database it is the demo's made-up follows and matches, on laptops and preview links only.
 */
export async function getReader(): Promise<Reader | null> {
  if (databaseConfigured()) {
    try {
      const saved = await savedFollowing();
      return saved && { following: saved.usernames, matches: {} };
    } catch (error) {
      logDatabaseFailure(error);
      return null;
    }
  }
  if (isLiveSite()) return null;
  return { following: demoFollowing, matches: demoMatches };
}

/** In alphabetical order by the name shown, then by username. The one order people are listed in. */
export function byName<Person extends PersonNamed>(people: Person[]): Person[] {
  return [...people].sort((a, b) => a.displayName.localeCompare(b.displayName, "en") || a.username.localeCompare(b.username, "en"));
}

/** A followed person as a row names them: who they are and the name of their picture, and not when the follow was made. */
function namedOnly({ username, displayName, picture }: PersonNamed): PersonNamed {
  return { username, displayName, ...(picture !== undefined && { picture }) };
}

export type PeoplePage = {
  /**
   * The id of the signed-in person, when their follows are kept in the account. The page sends it back with
   * every follow (see SIGNED_IN_AS_HEADER). Left out where a follow is kept only in the page.
   */
  account?: string;
  /** True when the people here have pages to open. The demo's made-up people have none. */
  real: boolean;
  /** Everyone the reader follows, in alphabetical order and no other. */
  following: PersonNamed[];
  /** The one followed person "Lately" is narrowed to, or null for everyone. */
  by: PersonNamed | null;
  /** What they watched, newest first: the first page. */
  lately: LatelyPage;
  /** People reached through a film the reader loved. Empty while "Lately" is narrowed to one person. */
  through: ThroughFilm[];
  /** Reviews of films watched this week, by anyone: only for a reader who follows nobody. */
  written: Watch[];
  /** True when the page shows everyone on Halation in place of "Lately" (`?show=everyone`). */
  showsEveryone: boolean;
  /**
   * People on Halation, the newest account first (#367). With `showsEveryone` it is the first page of everyone.
   * Otherwise it is the newest few, and only for a reader who follows nobody.
   */
  everyone: { people: FoundPerson[]; more: boolean };
};

const NOBODY: PeoplePage = {
  real: false,
  following: [],
  by: null,
  lately: { watches: [], next: null },
  through: [],
  written: [],
  showsEveryone: false,
  everyone: { people: [], more: false },
};

/** A made-up review as a watch. `films` are the films the demo has pages for. */
function demoWatches(films: Film[], following: string[]): Watch[] {
  return [...demoReviews]
    .filter((review) => following.includes(review.author))
    .sort((a, b) => b.watchedOn.localeCompare(a.watchedOn))
    .flatMap((review) => {
      const film = films.find((one) => one.id === review.filmId);
      if (!film) return [];
      const wrote = review.text.trim() !== "";
      return [
        {
          id: review.id,
          film: { filmId: film.id, title: film.title, year: film.year, ...(film.poster && { poster: film.poster }), accent: film.accent },
          watchedOn: review.watchedOn,
          rating: review.rating,
          didNotFinish: false,
          rewatch: review.rewatch === true,
          reviewed: wrote,
          by: { username: review.author, displayName: review.author },
          ...(wrote && !review.spoilers && { opening: openingLine(review) }),
        },
      ];
    });
}

/**
 * What the People page shows. `narrowTo` is the `?by=` of the address, which can be anything: only a person the
 * reader follows narrows the page, and anything else is the whole page. `showEveryone` is `?show=everyone`: the
 * page then lists everyone on Halation the reader may be shown (lib/people/everyone.ts) in place of "Lately".
 *
 * With a database: the people the signed-in person really follows, in alphabetical order, what they watched
 * (latelyFor in lib/people/lately.ts) and people reached through a film (lib/people/through-film.ts). Never a
 * made-up person. A reader who follows nobody gets the newest few people on Halation, the films and, under them,
 * reviews anyone wrote this week.
 * This throws when the database does not answer, so the page says it did not load and never tells a person who
 * follows people that they follow nobody.
 *
 * On a copy with no database it is built from the demo's made-up data, on laptops and preview links only.
 */
export async function getPeoplePage(narrowTo?: string, showEveryone = false): Promise<PeoplePage> {
  if (databaseConfigured()) {
    await connection();
    const user = await requireUser();
    if (user instanceof Response) return NOBODY;
    const following = byName(await listFollowing(user.id)).map(namedOnly);
    // Everyone on Halation takes the place of "Lately", whoever the reader follows, and is never narrowed.
    if (showEveryone) return { ...NOBODY, account: user.id, real: true, following, showsEveryone: true, everyone: await everyoneFor(user.id) };
    const by = following.find((person) => person.username === narrowTo?.toLowerCase()) ?? null;
    const page = { ...NOBODY, account: user.id, real: true, following, by };

    if (following.length === 0) {
      const [through, written, everyone] = await Promise.all([throughFilmsFor(user.id), writtenThisWeek(user.id), everyoneFor(user.id, 1, EVERYONE_ON_PEOPLE_SHOWN)]);
      return { ...page, through, written, everyone };
    }
    if (by) return { ...page, lately: await latelyFor(user.id, { by: by.username }) };
    const [lately, through] = await Promise.all([latelyFor(user.id), throughFilmsFor(user.id)]);
    return { ...page, lately, through };
  }

  if (isLiveSite()) return NOBODY;
  const following = byName(demoFollowing.map((name) => ({ username: name, displayName: name })));
  const by = following.find((person) => person.username === narrowTo) ?? null;
  const watches = demoWatches(await getDevFilms(), by ? [by.username] : demoFollowing);
  return { ...NOBODY, following, by, lately: { watches, next: null } };
}

export type FollowingScreen = {
  /** See PeoplePage. */
  account?: string;
  real: boolean;
  /** Everyone the reader follows, in alphabetical order. */
  following: PersonNamed[];
};

/**
 * The reader's own list of who they follow, for /profile/following: the same people GET /api/v1/me/following
 * answers with, in alphabetical order. Nobody else's can be asked for. This throws when the database does not
 * answer.
 */
export async function getFollowingScreen(): Promise<FollowingScreen> {
  if (databaseConfigured()) {
    await connection();
    const user = await requireUser();
    if (user instanceof Response) return { real: false, following: [] };
    return { account: user.id, real: true, following: byName(await listFollowing(user.id)).map(namedOnly) };
  }
  if (isLiveSite()) return { real: false, following: [] };
  return { real: false, following: byName(demoFollowing.map((name) => ({ username: name, displayName: name }))) };
}

/**
 * The signed-in person's id, for a page whose buttons write to their account: it goes back with every block
 * (see SIGNED_IN_AS_HEADER). Undefined when nobody is signed in, and on a copy of the site with no database,
 * which has nobody to block or report.
 */
export async function getMyAccount(): Promise<string | undefined> {
  if (!databaseConfigured()) return undefined;
  // Next.js can draw a page before anybody opens it. It never goes past this line then.
  await connection();
  const user = await requireUser();
  return user instanceof Response ? undefined : user.id;
}

export type BlockedRead = {
  /** See PeoplePage. */
  account: string;
  /** Everyone the reader has blocked, newest block first. */
  blocked: Blocked[];
};

/**
 * The reader's own list of who they have blocked, for the Account screen: the same people GET /api/v1/me/blocks
 * answers with. Nobody else's can be asked for. Null where there is nobody to block: signed out, or a copy with
 * no database, and when the database does not answer: the Account screen is complete without it.
 */
export async function getBlocked(): Promise<BlockedRead | null> {
  if (!databaseConfigured()) return null;
  // Waited for outside the try: while Next.js draws a page ahead of time this never answers, and that is not a failure.
  await connection();
  try {
    const user = await requireUser();
    if (user instanceof Response) return null;
    return { account: user.id, blocked: await listBlocks(user.id) };
  } catch (error) {
    logDatabaseFailure(error);
    return null;
  }
}

/**
 * How many people the signed-in person follows, for the line under their name on their own profile. With a
 * database it is who they really follow, and 0 when the database does not answer. On a copy with no database it
 * is the demo's number, and none on the live site.
 */
export async function getMyFollowingCount(): Promise<number> {
  if (databaseConfigured()) {
    // Waited for outside the try: while Next.js draws a page ahead of time this never answers, and that is not a failure.
    await connection();
    try {
      return (await savedFollowing())?.usernames.length ?? 0;
    } catch (error) {
      logDatabaseFailure(error);
      return 0;
    }
  }
  return isLiveSite() ? 0 : demoFollowing.length;
}

/**
 * The newest few watches of the people the signed-in person follows, for the home page. Empty for a person who
 * follows nobody, and when the database does not answer: the home page is complete without it.
 */
export async function getFriendsWatches(): Promise<{ watches: Watch[]; real: boolean }> {
  if (databaseConfigured()) {
    // Waited for outside the try: while Next.js draws a page ahead of time this never answers, and that is not a failure.
    await connection();
    try {
      const user = await requireUser();
      if (user instanceof Response) return { watches: [], real: true };
      return { watches: (await latelyFor(user.id, { atMost: HOME_FRIENDS_SHOWN })).watches, real: true };
    } catch (error) {
      logDatabaseFailure(error);
      return { watches: [], real: true };
    }
  }
  if (isLiveSite()) return { watches: [], real: false };
  return { watches: demoWatches(await getDevFilms(), demoFollowing).slice(0, HOME_FRIENDS_SHOWN), real: false };
}

/** What a person's profile page was given to draw. */
export type PersonRead =
  /** The person, as the reader may be shown them, and the reader's own id for the reads and the follow that come after. */
  | (PersonFound & { readerId: string })
  /** The reader opened more profiles in a short time than one account may (the "people-read" limit). */
  | { waitSeconds: number }
  /** Nobody to show. See below. */
  | null;

/**
 * The person at /@username, for whoever is signed in. It is asked once for a page, however many parts of the page ask.
 *
 * Null is one answer for all of these, so the page can only draw one not-found: a username nobody has, text that
 * could never be a username, a person a block stands between in either direction, a visitor who is not signed
 * in, and a copy of the site with no database, which has nobody. This throws when the database does not answer,
 * so the page says it did not load and never says a person is not there when they are.
 */
export const getPersonFor = cache(async (username: string): Promise<PersonRead> => {
  // Next.js can draw a page before anybody opens it, for a link on screen. It never goes past this line then,
  // so nothing is read, and nothing is counted, until a person opens the page.
  await connection();
  if (!databaseConfigured()) return null;
  const reader = await requireUser();
  if (reader instanceof Response) return null;
  const asked = personSchema.safeParse({ username });
  if (!asked.success) return null;

  // Counted like the routes that read a person, so an account cannot try usernames quickly to see which exist.
  const waitSeconds = await overLimit("people-read", reader.id);
  if (waitSeconds !== null) return { waitSeconds };

  const found = await personFor(reader.id, asked.data.username);
  return found && { ...found, readerId: reader.id };
});

/** What a person's public page was given to draw. */
export type PersonForVisitorsRead =
  | { person: PersonForVisitors }
  /** This network address opened more public pages in a short time than one may (the "people-read-signed-out" limit). */
  | { waitSeconds: number }
  /** Nobody to show. */
  | null;

/**
 * The person at /@username, for a visitor who is not signed in (#297). It is asked once for a page, however many
 * parts of the page ask. NOBODY'S SESSION IS READ HERE, and nothing here knows whether one exists: the answer
 * is the same for everyone who asks.
 *
 * Null is one answer for all of these, so the page can only draw one not-found: a username nobody has, text
 * that could never be a username, a person who has not chosen one, and a copy of the site with no database,
 * which has nobody. This throws when the database does not answer.
 */
export const getPersonForVisitors = cache(async (username: string): Promise<PersonForVisitorsRead> => {
  // Next.js can draw a page before anybody opens it. It never goes past this line then, so nothing is read, and
  // nothing is counted, until a visitor opens the page.
  await connection();
  if (!databaseConfigured()) return null;
  const asked = personSchema.safeParse({ username });
  if (!asked.success) return null;

  // Counted against the network address, because nobody is signed in: an address cannot try usernames quickly
  // to see which exist, or copy the public pages out.
  const waitSeconds = await overLimit("people-read-signed-out", null);
  if (waitSeconds !== null) return { waitSeconds };

  const person = await personForVisitors(asked.data.username);
  return person && { person };
});
