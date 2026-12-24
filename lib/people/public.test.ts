import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { RATE_LIMITS } from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { favouritesForVisitors, favouritesOf } from "@/lib/favourites/database";
import { countAgain } from "@/lib/limits";
import { fillLimit, from } from "@/lib/limits/test-limits";
import { listForVisitors, listOfPerson, listsForVisitors, publicListsOf } from "@/lib/lists/public";
import { personFor } from "./profile";
import { personForVisitors, recentLogsForVisitors, reviewsForVisitors } from "./public";
import { getPersonFor, getPersonForVisitors } from "./source";

// The public parts of a person's profile, as a visitor who is not signed in is given them (#297), against a real
// Postgres with our real migrations in it. Mara has one of everything: what anyone may see, and every kind of
// thing nobody else may. Sol has a username and nothing else. Ghost has an account and no username.

const test = vi.hoisted(() => ({ address: "203.0.113.150", sessionsRead: 0, signedInAs: null as string | null }) as {
  database: TestDatabase;
  address: string;
  sessionsRead: number;
  signedInAs: string | null;
});

vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  getDatabase: () => test.database,
  databaseConfigured: () => true,
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-real-ip": test.address }),
  cookies: async () => {
    throw new Error("A page for visitors read the cookies.");
  },
}));
vi.mock("@/lib/supabase/env", () => ({ supabaseConfigured: true }));
// Counts every time anything asks who is signed in.
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    test.sessionsRead++;
    const user = test.signedInAs && { id: test.signedInAs };
    return { auth: { getUser: async () => ({ data: { user }, error: null }) } };
  },
}));

const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";
const SOL = "33333333-3333-4333-8333-333333333333";
const GHOST = "44444444-4444-4444-8444-444444444444";

/** Everything Mara keeps to herself, as it would look anywhere in an answer. */
const SECRETS = /Nobody is to know she saw this|Words she kept to herself|Ingrid from work|second-date|Prism Cinema|At the Prism|on 35mm|director's cut|The Hidden Reel|Only I see this list|Taken down by an admin/;
/** The names of fields no visitor's answer may carry, in either spelling. */
const NEVER_NAMED = /watched_?with|tags|details_?line|how_?watched|"cut"|version_?note|"place"|import_?id|only_?me|review_?private|removed|films_?logged|show_?counts|hidden_?from|following|follow|"yours":true|user_?id|owner_?id|avatar/i;

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) => (await database.$client.query<Row>(query, values)).rows;
let openList: string;
let closedList: string;

beforeAll(async () => {
  database = await testDatabase();
  test.database = database;
  for (const person of [TESS, MARA, SOL, GHOST]) await addAccount(database, person);
  await sql(
    `insert into profiles (id, username, display_name, pronouns, about, link, show_counts) values
      ($1, 'tess', 'Tess', null, null, null, true),
      ($2, 'mara_k', 'Mara Lindqvist', 'she/her', 'Projectionist.', 'https://mara.example/writing', true),
      ($3, 'sol', null, null, null, null, true),
      ($4, null, 'Ghost', null, 'No username chosen.', null, true)`,
    [TESS, MARA, SOL, GHOST],
  );

  const titles = ["Mirror Lake", "Paper Harbour", "Quarry Light", "Open Witness", "Salt and Telegraph", "Room and Mirror", "The Hidden Reel", "Glass Orchard"];
  const films: string[] = [];
  for (const [at, title] of titles.entries()) films.push(await addFilm(database, 981000 + at, { title, year: 1970 + at }));
  const [lake, harbour, quarry, witness, salt, room, hidden, orchard] = films;

  // What others may see, each with every private detail a log can carry.
  await sql(
    `insert into logs (user_id, film_id, watched_on, rating, review, spoilers, rewatch, watched_with, tags, place, details_line, how_watched, cut, version_note) values
      ($1, $2, '2026-12-10', 4.5, 'The lake keeps every secret but its own.', false, true, 'Ingrid from work', '{second-date}', 'Prism Cinema', 'At the Prism, with Ingrid', 'on 35mm', 'director''s cut', 'on 35mm'),
      ($1, $3, '2026-11-02', 3, '', false, false, 'Ingrid from work', '{second-date}', 'Prism Cinema', 'At the Prism, with Ingrid', null, null, null),
      ($1, $4, '2026-10-05', 4, 'He never left the quarry at all.', true, false, null, '{}', null, null, null, null, null),
      ($1, $5, null, 5, '', false, false, null, '{}', null, null, null, null, null)`,
    [MARA, lake, harbour, quarry, witness],
  );
  // What nobody else may: a private review, an "only me" log, and a review an admin took down.
  await sql("insert into logs (user_id, film_id, watched_on, rating, review, review_private) values ($1, $2, '2026-09-09', 2, 'Words she kept to herself.', true)", [MARA, room]);
  await sql("insert into logs (user_id, film_id, watched_on, rating, review, only_me) values ($1, $2, '2026-12-20', 1, 'Nobody is to know she saw this.', true)", [MARA, hidden]);
  await sql("insert into logs (user_id, film_id, watched_on, rating, review, review_removed_at) values ($1, $2, '2026-08-08', 3.5, 'Taken down by an admin.', now())", [MARA, salt]);

  await sql("insert into favourites (user_id, film_id, position) values ($1, $2, 0), ($1, $3, 1)", [MARA, witness, lake]);
  [{ id: openList }] = await sql<{ id: string }>("insert into lists (user_id, name, description, ranked, only_me) values ($1, 'Films I have projected', 'In order.', true, false) returning id", [MARA]);
  await sql("insert into list_films (list_id, film_id, position, note) values ($1, $2, 0, 'A note beside it.'), ($1, $3, 1, '')", [openList, lake, orchard]);
  [{ id: closedList }] = await sql<{ id: string }>("insert into lists (user_id, name, only_me) values ($1, 'Only I see this list', true) returning id", [MARA]);
  await sql("insert into list_films (list_id, film_id, position, note) values ($1, $2, 0, '')", [closedList, hidden]);
});

beforeEach(async () => {
  Object.assign(test, { address: "203.0.113.150", sessionsRead: 0, signedInAs: null });
  countAgain();
  await sql("delete from rate_limits");
  await sql("delete from blocks");
});

/** Everything the public page reads for one username, as one answer. */
async function everythingFor(username: string) {
  return {
    person: await personForVisitors(username),
    recent: await recentLogsForVisitors(username, 5),
    reviews: await reviewsForVisitors(username, 3),
    favourites: await favouritesForVisitors(username),
    lists: await listsForVisitors(username),
  };
}

describe("what a visitor who is not signed in is given of a person", () => {
  it("is exactly these fields of who they are, and no count of films", async () => {
    expect(await personForVisitors("mara_k")).toEqual({
      username: "mara_k",
      displayName: "Mara Lindqvist",
      pronouns: "she/her",
      about: "Projectionist.",
      link: "https://mara.example/writing",
    });
    // The signed-in read of the same person has the count. The visitor's has no such field at all.
    expect((await personFor(TESS, "mara_k"))?.person.filmsLogged).toBe(6);
    expect(await personForVisitors("mara_k")).not.toHaveProperty("filmsLogged");
    expect(await personForVisitors("mara_k")).not.toHaveProperty("following");
    // The username in the address is read whatever its capitals.
    expect(await personForVisitors("MARA_K")).toEqual(await personForVisitors("mara_k"));
  });

  it("is exactly these fields of a log in Recently watched: newest watch day first, only logs with a day, never one that is only hers", async () => {
    const recent = await recentLogsForVisitors("mara_k", 5);
    expect(recent?.map((log) => [log.film.title, log.watchedOn, log.rating])).toEqual([
      ["Mirror Lake", "2026-12-10", 4.5],
      ["Paper Harbour", "2026-11-02", 3],
      ["Quarry Light", "2026-10-05", 4],
      // The words are private. That the film was logged is not.
      ["Room and Mirror", "2026-09-09", 2],
      ["Salt and Telegraph", "2026-08-08", 3.5],
    ]);
    for (const log of recent ?? []) expect(Object.keys(log).sort()).toEqual(["didNotFinish", "film", "id", "rating", "watchedOn"]);
    for (const log of recent ?? []) expect(Object.keys(log.film).sort()).toEqual(["filmId", "title", "year"]);
    // It gives at most what it is asked for, and there is no next page to ask for.
    expect(await recentLogsForVisitors("mara_k", 2)).toHaveLength(2);
  });

  it("is exactly these fields of a published review, and never a private one, one on a log that is only hers, or one taken down", async () => {
    const reviews = await reviewsForVisitors("mara_k", 10);
    expect(reviews?.map((review) => [review.film.title, review.text, review.spoilers])).toEqual([
      ["Mirror Lake", "The lake keeps every secret but its own.", false],
      ["Quarry Light", "He never left the quarry at all.", true],
    ]);
    for (const review of reviews ?? []) {
      expect(Object.keys(review).sort()).toEqual(["didNotFinish", "film", "id", "rating", "rewatch", "spoilers", "text", "watchedOn"]);
    }
    expect(await reviewsForVisitors("mara_k", 1)).toHaveLength(1);
  });

  it("gives her favourites in her order, and only the lists she made public, with their films and notes", async () => {
    expect((await favouritesForVisitors("mara_k"))?.map((film) => film.title)).toEqual(["Open Witness", "Mirror Lake"]);
    const lists = await listsForVisitors("mara_k");
    expect(lists).toHaveLength(1);
    expect(lists?.[0]).toMatchObject({
      id: openList,
      name: "Films I have projected",
      description: "In order.",
      ranked: true,
      yours: false,
      by: { username: "mara_k", displayName: "Mara Lindqvist" },
      entries: [{ film: { title: "Mirror Lake" }, note: "A note beside it." }, { film: { title: "Glass Orchard" } }],
    });
    expect(await listForVisitors("mara_k", openList)).toEqual(lists?.[0]);
  });

  it("carries nothing she keeps to herself, no private field by name, and nobody's account id, anywhere in any answer", async () => {
    const text = JSON.stringify({ ...(await everythingFor("mara_k")), list: await listForVisitors("mara_k", openList) });
    expect(text).not.toMatch(SECRETS);
    expect(text).not.toMatch(NEVER_NAMED);
    for (const field of ["watchedWith", "watched_with", "tags", "detailsLine", "details_line", "howWatched", "cut", "versionNote", "place", "importId", "onlyMe", "reviewPrivate", "filmsLogged", "following", "showCounts"]) {
      expect(text, field).not.toContain(`"${field}"`);
    }
    for (const person of [TESS, MARA, SOL, GHOST]) expect(text).not.toContain(person);
  });

  it("gives a private list, an id no list has, text that is no id and a list under another name the same nothing", async () => {
    expect(await listForVisitors("mara_k", closedList)).toBeNull();
    expect(await listForVisitors("mara_k", "00000000-0000-4000-8000-000000000000")).toBeNull();
    for (const text of ["nonsense", "", "1; drop table lists", `${openList}x`]) expect(await listForVisitors("mara_k", text), text).toBeNull();
    expect(await listForVisitors("sol", openList)).toBeNull();
    expect(await listForVisitors("nobody_has_this", openList)).toBeNull();
    // Made private, it is gone from the very next read.
    await sql("update lists set only_me = true where id = $1", [openList]);
    expect(await listForVisitors("mara_k", openList)).toBeNull();
    expect(await listsForVisitors("mara_k")).toEqual([]);
    await sql("update lists set only_me = false where id = $1", [openList]);
  });

  it("takes a review back the moment it is made private: nothing is kept between two reads", async () => {
    await sql("update logs set review_private = true where user_id = $1 and review like 'The lake%'", [MARA]);
    expect((await reviewsForVisitors("mara_k", 10))?.map((review) => review.film.title)).toEqual(["Quarry Light"]);
    await sql("update logs set review_private = false where user_id = $1 and review like 'The lake%'", [MARA]);
    await sql("update logs set only_me = true where user_id = $1 and review like 'The lake%'", [MARA]);
    expect(JSON.stringify(await everythingFor("mara_k"))).not.toContain("The lake keeps");
    expect((await recentLogsForVisitors("mara_k", 5))?.map((log) => log.film.title)).not.toContain("Mirror Lake");
    await sql("update logs set only_me = false where user_id = $1 and review like 'The lake%'", [MARA]);
  });

  it("answers a username nobody has, a person with no username and text that is no username with the same nothing", async () => {
    const nobody = { person: null, recent: null, reviews: null, favourites: null, lists: null };
    for (const username of ["nobody_has_this", "ghost", "", "%", "mara_k' or '1'='1"]) expect(await everythingFor(username), username).toEqual(nobody);
    for (const username of ["nobody_has_this", "ghost", "x", "has spaces", "../mara_k"]) expect(await getPersonForVisitors(username), username).toBeNull();
  });

  it("answers a person who hid their page from visitors exactly as a username nobody has, and gives it back when they turn that off", async () => {
    const open = { ...(await everythingFor("mara_k")), list: await listForVisitors("mara_k", openList), page: await getPersonForVisitors("mara_k") };
    const signedIn = async () => ({
      person: await personFor(TESS, "mara_k"),
      favourites: await favouritesOf("mara_k", TESS),
      lists: await publicListsOf("mara_k", TESS),
      list: await listOfPerson("mara_k", openList, TESS),
    });
    const signedInBefore = await signedIn();
    expect(signedInBefore.person).not.toBeNull();
    expect(signedInBefore.list).not.toBeNull();

    await sql("update profiles set hidden_from_visitors = true where id = $1", [MARA]);
    const hidden = { ...(await everythingFor("mara_k")), list: await listForVisitors("mara_k", openList), page: await getPersonForVisitors("mara_k") };
    const nobody = { ...(await everythingFor("nobody_has_this")), list: await listForVisitors("nobody_has_this", openList), page: await getPersonForVisitors("nobody_has_this") };
    expect(hidden).toEqual(nobody);
    expect(hidden).toEqual({ person: null, recent: null, reviews: null, favourites: null, lists: null, list: null, page: null });
    // In capitals too, and nobody else's page went with it.
    expect(await personForVisitors("MARA_K")).toBeNull();
    expect(await personForVisitors("sol")).not.toBeNull();
    // A signed-in reader is shown what they were before.
    expect(await signedIn()).toEqual(signedInBefore);

    await sql("update profiles set hidden_from_visitors = false where id = $1", [MARA]);
    expect({ ...(await everythingFor("mara_k")), list: await listForVisitors("mara_k", openList), page: await getPersonForVisitors("mara_k") }).toEqual(open);
  });

  it("gives a person with a username and nothing else an empty page, not nothing", async () => {
    expect(await everythingFor("sol")).toEqual({
      person: { username: "sol", displayName: expect.any(String), pronouns: null, about: null, link: null },
      recent: [],
      reviews: [],
      favourites: [],
      lists: [],
    });
  });

  it("is not changed by a block, which joins two accounts: a visitor has none", async () => {
    const before = await everythingFor("mara_k");
    await sql("insert into blocks (blocker_id, blocked_id) values ($1, $2), ($2, $1)", [MARA, TESS]);
    expect(await everythingFor("mara_k")).toEqual(before);
    // The signed-in read between the two is closed by it, as before.
    expect(await personFor(TESS, "mara_k")).toBeNull();
  });
});

describe("the page's read, for a visitor", () => {
  it("never asks who is signed in, and gives a signed-in person's browser the same answer as anyone's", async () => {
    const asVisitor = await getPersonForVisitors("mara_k");
    test.signedInAs = TESS;
    const withSession = await getPersonForVisitors("mara_k");
    await everythingFor("mara_k");
    expect(withSession).toEqual(asVisitor);
    expect(asVisitor).toEqual({ person: await personForVisitors("mara_k") });
    expect(test.sessionsRead).toBe(0);
  });

  it("leaves the signed-in read as it was: the reader, whether they follow, and the count", async () => {
    test.signedInAs = TESS;
    await sql("insert into follows (follower_id, followee_id) values ($1, $2) on conflict do nothing", [TESS, MARA]);
    expect(await getPersonFor("mara_k")).toEqual({
      yours: false,
      following: true,
      readerId: TESS,
      person: { username: "mara_k", displayName: "Mara Lindqvist", pronouns: "she/her", about: "Projectionist.", link: "https://mara.example/writing", filmsLogged: 6 },
    });
    expect(test.sessionsRead).toBeGreaterThan(0);
    // And with nobody signed in it still gives nothing: the public page is a different read, not this one opened up.
    test.signedInAs = null;
    expect(await getPersonFor("sol")).toBeNull();
    await sql("delete from follows");
  });

  it("is counted against the network address, and refused past the limit with how long to wait", async () => {
    const { max } = RATE_LIMITS["people-read-signed-out"];
    await fillLimit(database, "people-read-signed-out", from("203.0.113.151"), 1);
    test.address = "203.0.113.151";
    // The last one the address may have, counted whether or not there is such a person.
    expect(await getPersonForVisitors("nobody_has_this")).toBeNull();
    const refused = await getPersonForVisitors("sol");
    expect(refused).toEqual({ waitSeconds: expect.any(Number) });
    expect(await getPersonForVisitors("still_nobody")).toEqual({ waitSeconds: expect.any(Number) });
    expect(max).toBeGreaterThan(0);

    // Another address is not held up by it, and no signed-in person's count is touched.
    test.address = "203.0.113.152";
    expect(await getPersonForVisitors("sol")).toMatchObject({ person: { username: "sol" } });
    const names = (await sql<{ name: string }>("select distinct name from rate_limits")).map((row) => row.name);
    expect(names).toEqual(["people-read-signed-out"]);
  });
});
