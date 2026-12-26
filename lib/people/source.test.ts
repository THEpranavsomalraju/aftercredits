import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { HOME_FRIENDS_SHOWN } from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { demoFollowing } from "@/lib/demo/people";
import { follow } from "./follows";
import { getFollowingScreen, getFriendsWatches, getMyFollowingCount, getPeoplePage, getReader } from "./source";

// What the People page, the home page's strip, the Following screen and the review order are given, with a
// database and without one.

const test = vi.hoisted(() => ({ configured: true, live: false, signedInAs: null as string | null }) as {
  database: TestDatabase | null;
  configured: boolean;
  live: boolean;
  signedInAs: string | null;
});

vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  databaseConfigured: () => test.configured,
  getDatabase: () => {
    if (!test.database) throw new Error("connect ECONNREFUSED 10.0.0.7:5432");
    return test.database;
  },
}));
vi.mock("@/lib/env", () => ({ isLiveSite: () => test.live }));
vi.mock("@/lib/supabase/env", () => ({ supabaseConfigured: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const user = test.signedInAs && { id: test.signedInAs };
    return { auth: { getUser: async () => ({ data: { user }, error: null }) } };
  },
}));

const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";
const THEO = "33333333-3333-4333-8333-333333333333";

let database: TestDatabase;

beforeAll(async () => {
  database = await testDatabase();
  for (const person of [TESS, MARA, THEO]) await addAccount(database, person);
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, live: false, signedInAs: TESS });
  await database.$client.query("delete from profiles");
  await database.$client.query("insert into profiles (id, username) values ($1, 'tess'), ($2, 'mara_k'), ($3, 'theo')", [TESS, MARA, THEO]);
});

const sql = (query: string, values: unknown[] = []) => database.$client.query(query, values);

describe("with a database", () => {
  it("lists the people the signed-in person really follows, in alphabetical order by name, and says whose page it is", async () => {
    await sql("update profiles set display_name = 'Zora' where id = $1", [MARA]);
    await sql("update profiles set display_name = 'Abel' where id = $1", [THEO]);
    await follow(TESS, "mara_k");
    await follow(TESS, "theo");
    const page = await getPeoplePage();
    expect(page.account).toBe(TESS);
    expect(page.real).toBe(true);
    // Theo was followed last and is named first: the order is the alphabet and nothing else.
    expect(page.following).toEqual([
      { username: "theo", displayName: "Abel" },
      { username: "mara_k", displayName: "Zora" },
    ]);
    expect(page.by).toBeNull();
    expect(await getFollowingScreen()).toEqual({ account: TESS, real: true, following: page.following });
    expect(await getMyFollowingCount()).toBe(2);
  });

  it("gives what the followed people watched, and narrows it to one of them and to nobody else", async () => {
    const film = await addFilm(database, 940001 + Math.floor(Math.random() * 50000), { title: "Mirror Lake" });
    await sql("insert into logs (user_id, film_id, watched_on, rating) values ($1, $3, '2026-12-02', 4), ($2, $3, '2026-12-01', 3)", [MARA, THEO, film]);
    await follow(TESS, "mara_k");
    expect((await getPeoplePage()).lately.watches.map((watch) => watch.by.username)).toEqual(["mara_k"]);
    expect((await getFriendsWatches()).watches.map((watch) => watch.by.username)).toEqual(["mara_k"]);

    await follow(TESS, "theo");
    expect((await getPeoplePage()).lately.watches.map((watch) => watch.by.username)).toEqual(["mara_k", "theo"]);
    const narrowed = await getPeoplePage("THEO");
    expect(narrowed.by).toEqual({ username: "theo", displayName: "Theo" });
    expect(narrowed.lately.watches.map((watch) => watch.by.username)).toEqual(["theo"]);
    // Anything that is not a person she follows is the whole page.
    for (const by of ["tess", "nobody", "no such person!", ""]) {
      const whole = await getPeoplePage(by);
      expect(whole.by, by).toBeNull();
      expect(whole.lately.watches, by).toHaveLength(2);
    }
  });

  it("shows everyone on Halation in place of what the followed people watched, when asked, and the newest few only to a person who follows nobody", async () => {
    await sql("update profiles set created_at = '2026-01-01T00:00:00Z' where id = $1", [MARA]);
    await sql("update profiles set created_at = '2026-02-01T00:00:00Z' where id = $1", [THEO]);
    await follow(TESS, "mara_k");
    // Following someone: no list of people on the page itself.
    const lately = await getPeoplePage();
    expect(lately.showsEveryone).toBe(false);
    expect(lately.everyone).toEqual({ people: [], more: false });

    // Asked for: everyone but herself, the newest account first, with her own follows marked. It is never narrowed.
    for (const by of [undefined, "mara_k"]) {
      const page = await getPeoplePage(by, true);
      expect(page.showsEveryone).toBe(true);
      expect(page.everyone).toEqual({
        people: [
          { username: "theo", displayName: "Theo", following: false },
          { username: "mara_k", displayName: "Mara K", following: true },
        ],
        more: false,
      });
      expect(page.by).toBeNull();
      expect(page.lately.watches).toEqual([]);
      expect(page.following).toEqual([{ username: "mara_k", displayName: "Mara K" }]);
      expect(page.account).toBe(TESS);
    }
  });

  it("never lists a made-up person, and never who someone else follows", async () => {
    await follow(MARA, "theo");
    const page = await getPeoplePage();
    // Following nobody, she is shown the other people on the site (#367), and still not who any of them follows.
    expect(page).toEqual({
      account: TESS,
      real: true,
      following: [],
      by: null,
      lately: { watches: [], next: null },
      through: [],
      written: [],
      showsEveryone: false,
      everyone: { people: expect.arrayContaining([{ username: "mara_k", displayName: "Mara K", following: false }, { username: "theo", displayName: "Theo", following: false }]), more: false },
    });
    expect(page.everyone.people).toHaveLength(2);
    for (const madeUp of demoFollowing) expect(JSON.stringify(page)).not.toContain(madeUp);
    expect(await getFriendsWatches()).toEqual({ watches: [], real: true });
    expect(await getMyFollowingCount()).toBe(0);
  });

  it("lists nobody, and gives no account, when nobody is signed in", async () => {
    await follow(TESS, "mara_k");
    test.signedInAs = null;
    expect(await getPeoplePage()).toEqual({ real: false, following: [], by: null, lately: { watches: [], next: null }, through: [], written: [], showsEveryone: false, everyone: { people: [], more: false } });
    expect(await getFollowingScreen()).toEqual({ real: false, following: [] });
    expect(await getFriendsWatches()).toEqual({ watches: [], real: true });
    expect(await getMyFollowingCount()).toBe(0);
    expect(await getReader()).toBeNull();
  });

  it("gives the review order who the person follows, with no matches yet", async () => {
    await follow(TESS, "mara_k");
    await follow(TESS, "theo");
    const reader = await getReader();
    expect(reader?.following.sort()).toEqual(["mara_k", "theo"]);
    expect(reader?.matches).toEqual({});
  });

  it("does not show an empty People page when the database fails, and leaves the home page its strip out", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    test.database = null;
    await expect(getPeoplePage()).rejects.toThrow();
    await expect(getFollowingScreen()).rejects.toThrow();
    expect(await getFriendsWatches()).toEqual({ watches: [], real: true });
    expect(await getMyFollowingCount()).toBe(0);
    expect(await getReader()).toBeNull();
    vi.restoreAllMocks();
  });
});

describe("with no database", () => {
  beforeEach(() => {
    test.configured = false;
  });

  it("is the demo's made-up people, in alphabetical order, with no account to save a follow to and no pages to open", async () => {
    const page = await getPeoplePage();
    expect(page.account).toBeUndefined();
    expect(page.real).toBe(false);
    expect(page.following.map((person) => person.username)).toEqual([...demoFollowing].sort());
    expect(page.lately.watches.length).toBeGreaterThan(0);
    for (const watch of page.lately.watches) expect(demoFollowing).toContain(watch.by.username);
    const days = page.lately.watches.map((watch) => watch.watchedOn);
    expect(days).toEqual([...days].sort().reverse());
    expect(page.through).toEqual([]);
    expect(page.written).toEqual([]);

    const one = await getPeoplePage(demoFollowing[0]);
    expect(one.by?.username).toBe(demoFollowing[0]);
    expect(new Set(one.lately.watches.map((watch) => watch.by.username))).toEqual(new Set([demoFollowing[0]]));

    const friends = await getFriendsWatches();
    expect(friends.real).toBe(false);
    expect(friends.watches).toHaveLength(HOME_FRIENDS_SHOWN);
    expect((await getFollowingScreen()).following).toHaveLength(demoFollowing.length);
    expect(await getMyFollowingCount()).toBe(demoFollowing.length);
    expect((await getReader())?.following).toEqual(demoFollowing);
  });

  it("is nobody on the live site", async () => {
    test.live = true;
    expect(await getPeoplePage()).toEqual({ real: false, following: [], by: null, lately: { watches: [], next: null }, through: [], written: [], showsEveryone: false, everyone: { people: [], more: false } });
    expect(await getFriendsWatches()).toEqual({ watches: [], real: false });
    expect(await getFollowingScreen()).toEqual({ real: false, following: [] });
    expect(await getMyFollowingCount()).toBe(0);
    expect(await getReader()).toBeNull();
  });
});
