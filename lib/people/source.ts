import { connection } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { databaseConfigured, logDatabaseFailure } from "@/lib/db";
import { demoFollowing, demoMatches, demoPeople } from "@/lib/demo/people";
import { demoReviews } from "@/lib/demo/reviews";
import { isLiveSite } from "@/lib/env";
import { getDevFilms } from "@/lib/films/dev";
import { listFollowing } from "./follows";
import type { Reader } from "./reader";
import { buildPeople, type PersonRow } from "./reviewers";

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

export type PeoplePage = {
  /** Everyone the page could show. See peopleSections for who is listed where. */
  people: PersonRow[];
  /** The usernames the viewer already follows. */
  following: string[];
  /**
   * The id of the signed-in person, when their follows are kept in the account. The page sends it back with
   * every follow (see SIGNED_IN_AS_HEADER). Left out where a follow is kept only in the page.
   */
  account?: string;
};

/**
 * What the People page shows.
 *
 * With a database: the people the signed-in person really follows, and never a made-up one beside them. Nobody
 * is listed as close in taste until matches are stored (#51). This throws when the database does not answer,
 * so the page says it did not load and never shows "You’re not following anyone." to a person who is.
 *
 * On a copy with no database it is built from the demo's made-up data, on laptops and preview links only.
 */
export async function getPeoplePage(): Promise<PeoplePage> {
  if (databaseConfigured()) {
    const saved = await savedFollowing();
    if (!saved) return { people: [], following: [] };
    // The avatar's own plain color: a person has not chosen one. What they reviewed last is not read here yet.
    const people = saved.usernames.map((name) => ({ person: { name, color: "var(--ink)" }, match: null, latest: null, recent: [] }));
    return { people, following: saved.usernames, account: saved.person };
  }

  const reader = await getReader();
  if (!reader) return { people: [], following: [] };
  return { people: buildPeople(demoPeople, await getDevFilms(), demoReviews, reader), following: reader.following };
}
