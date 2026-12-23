import { readdir, readFile } from "node:fs/promises";
import { eq, sql as fragment } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SIGNED_IN_AS_HEADER } from "@/lib/api/signed-in-as";
import { LISTS_API_PAGE_SIZE, RATE_LIMITS } from "@/lib/config";
import { blocks, lists, profiles } from "@/lib/db/schema";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { publicFavouritesAnswerSchema } from "@/lib/favourites/wire";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { isListPublic, listIsPublicTo } from "@/lib/lists/public";
import { publicListAnswerSchema, publicListsAnswerSchema } from "@/lib/lists/wire";
import { PATCH } from "../me/lists/[id]/route";
import { GET as getFavourites } from "../people/[username]/favourites/route";
import { GET as getListsOf } from "../people/[username]/lists/route";
import { GET as getList } from "./[id]/route";

// The routes that show one person's lists and favourites to another, against a real Postgres with our real
// migrations in it. Only the sign-in is made up. Tess keeps a list only she may read and a list she lets others
// read. Mara is another person, and Noor has not chosen a username. Whatever Mara asks, nothing of the private
// list may reach her, and she must never be able to tell it from a list nobody has.

const test = vi.hoisted(() => ({ configured: true, signedInAs: null as string | null }) as {
  database: TestDatabase | null;
  configured: boolean;
  signedInAs: string | null;
});

vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  databaseConfigured: () => test.configured,
  getDatabase: () => {
    if (!test.database) throw new Error("connect ECONNREFUSED 10.0.0.7:5432");
    return test.database;
  },
}));
vi.mock("@/lib/supabase/env", () => ({ supabaseConfigured: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const user = test.signedInAs && { id: test.signedInAs };
    return { auth: { getUser: async () => ({ data: { user }, error: null }) } };
  },
}));

const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";
const NOOR = "33333333-3333-4333-8333-333333333333";
const API = "http://localhost/api/v1";
const STALKER = 1398;
const SOLARIS = 593;
const NOT_FOUND = { error: "That list wasn’t found." };
const NO_PERSON = { error: "That person wasn’t found." };

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** Tess's list that only she may read, her list that others may read, Noor's list that she made public, and an id nobody has. */
const [PRIVATE, PUBLIC, NOORS, NOBODYS] = [id(1), id(2), id(3), id(9)];
/** Every word of the private list. None may ever be in an answer to another person. */
const SECRETS = /Tess’s secret|Hidden words|Private note|Solaris/;
/** Anything that would give away an account. */
const ACCOUNT = /user_?id|owner_?id|ownerId|blocker|11111111-1111|33333333-3333/i;

const list = (listId: string) => getList(new Request(`${API}/lists/${listId}`), { params: Promise.resolve({ id: listId }) });
const listsOf = (username: string, query = "") =>
  getListsOf(new Request(`${API}/people/${username}/lists${query}`), { params: Promise.resolve({ username }) });
const favouritesOf = (username: string) =>
  getFavourites(new Request(`${API}/people/${username}/favourites`), { params: Promise.resolve({ username }) });
const change = (listId: string, body: unknown) =>
  PATCH(
    new Request(`${API}/me/lists/${listId}`, { method: "PATCH", headers: { [SIGNED_IN_AS_HEADER]: test.signedInAs ?? "" }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: listId }) },
  );

/** Sends a request as one person. Who is asking is read first, so several can be started at once. */
function as<T>(person: string, request: () => T): T {
  test.signedInAs = person;
  return request();
}

/** Everything about an answer a person could tell two answers apart by. */
async function whole(response: Response | Promise<Response>) {
  const answer = await response;
  return { status: answer.status, body: await answer.text(), headers: [...answer.headers.entries()].sort() };
}

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;

/** Every list one person has and every film in them, every column, as text. */
async function everyRowOf(person: string): Promise<string> {
  const [found] = await sql<{ rows: string }>(
    `select coalesce(jsonb_agg(to_jsonb(lists) || jsonb_build_object('films',
       (select jsonb_agg(to_jsonb(list_films) order by position) from list_films where list_id = lists.id)) order by lists.id)::text, 'no rows') as rows
     from lists where user_id = $1`,
    [person],
  );
  return found.rows;
}

const block = (blocker: string, blocked: string) => sql("insert into blocks (blocker_id, blocked_id) values ($1, $2)", [blocker, blocked]);

beforeAll(async () => {
  database = await testDatabase();
  for (const person of [TESS, MARA, NOOR]) await addAccount(database, person);
  await addFilm(database, STALKER, { title: "Stalker", year: 1979 });
  await addFilm(database, SOLARIS, { title: "Solaris" });
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: MARA });
  await sql("delete from profiles");
  // Every test starts with nothing counted toward a rate limit, and with the counts being kept.
  await sql("delete from rate_limits");
  countAgain();
  await sql("insert into profiles (id, username, display_name) values ($1, 'tess', 'Tess Okafor'), ($2, 'mara', null), ($3, null, null)", [TESS, MARA, NOOR]);
  await sql(
    `insert into lists (id, user_id, name, description, only_me) values
       ($1, $4, 'Tess’s secret', 'Hidden words', true),
       ($2, $4, 'Slow cinema', 'Long takes.', false),
       ($3, $5, 'Noor’s list', '', false)`,
    [PRIVATE, PUBLIC, NOORS, TESS, NOOR],
  );
  await sql(
    `insert into list_films (list_id, film_id, position, note)
     select l.id, f.id, 0, n.note
     from (values ($1::uuid, $4::int, 'Private note'), ($2::uuid, $5::int, 'The Zone.'), ($3::uuid, $5::int, 'Noor’s note')) as n (list_id, tmdb_id, note)
     join lists l on l.id = n.list_id join films f on f.tmdb_id = n.tmdb_id`,
    [PRIVATE, PUBLIC, NOORS, SOLARIS, STALKER],
  );
  await sql("insert into favourites (user_id, film_id, position) select $1, id, 0 from films where tmdb_id = $2", [TESS, STALKER]);
  await sql("insert into favourites (user_id, film_id, position) select $1, id, 0 from films where tmdb_id = $2", [NOOR, STALKER]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("every route", () => {
  const everyRoute = () => [list(PUBLIC), listsOf("tess"), favouritesOf("tess")];

  it("refuses a person who is not signed in", async () => {
    test.signedInAs = null;
    for (const response of await Promise.all(everyRoute())) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Sign in first." });
    }
  });

  it("gives an honest error when the database does not answer, without the reason", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    test.database = null;
    for (const response of await Promise.all(everyRoute())) {
      expect(response.status).toBe(503);
      const text = await response.text();
      expect(JSON.parse(text)).toEqual({ error: "The site didn’t answer. Nothing was changed. Try again." });
      expect(text).not.toMatch(/ECONNREFUSED|10\.0\.0\.7/);
    }
  });

  it("says it cannot read on a copy with no database", async () => {
    test.configured = false;
    const [one, many, favourites] = await Promise.all(everyRoute());
    for (const response of [one, many]) expect(await response.json()).toEqual({ error: "Lists can’t be read on this copy yet." });
    expect(await favourites.json()).toEqual({ error: "Favourites can’t be read on this copy yet." });
    for (const response of [one, many, favourites]) expect(response.status).toBe(503);
  });

  it("tells everything between the server and the reader to keep no answer, found or not", async () => {
    for (const response of await Promise.all([...everyRoute(), list(PRIVATE), list(NOBODYS), listsOf("nobody_here"), favouritesOf("nobody_here")])) {
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    }
  });
});

describe("a list its owner lets others read", () => {
  it("is given to another person with its films and notes, and names its owner by username only", async () => {
    const response = await as(MARA, () => list(PUBLIC));
    expect(response.status).toBe(200);
    const text = await response.text();
    const { list: found } = publicListAnswerSchema.parse(JSON.parse(text));
    expect(found).toMatchObject({
      id: PUBLIC,
      name: "Slow cinema",
      description: "Long takes.",
      ranked: false,
      by: { username: "tess", displayName: "Tess Okafor" },
      yours: false,
      entries: [{ note: "The Zone.", film: { filmId: "tmdb-1398", tmdbId: STALKER, title: "Stalker" } }],
    });
    // Exactly these parts and no others: a new column on lists reaches nobody until it is chosen.
    expect(Object.keys(JSON.parse(text).list).sort()).toEqual(["by", "createdAt", "description", "entries", "id", "name", "ranked", "updatedAt", "yours"]);
    expect(text).not.toMatch(ACCOUNT);
  });

  it("is among the lists its owner shows, and the list only they may read is not", async () => {
    const response = await as(MARA, () => listsOf("tess"));
    expect(response.status).toBe(200);
    const text = await response.text();
    const answer = publicListsAnswerSchema.parse(JSON.parse(text));
    expect(answer.lists.map((found) => found.id)).toEqual([PUBLIC]);
    expect(answer.next).toBeNull();
    expect(text).not.toMatch(SECRETS);
    expect(text).not.toMatch(ACCOUNT);
    // However the username is typed.
    expect(publicListsAnswerSchema.parse(await (await listsOf("TESS")).json()).lists.map((found) => found.id)).toEqual([PUBLIC]);
  });

  it(`comes ${LISTS_API_PAGE_SIZE} lists a page, every public list once across the pages, and never a private one`, async () => {
    const more = LISTS_API_PAGE_SIZE + 1;
    await sql(
      `insert into lists (id, user_id, name, only_me)
       select ('00000000-0000-4000-8000-' || lpad((100 + n)::text, 12, '0'))::uuid, $1, case when n % 2 = 0 then 'Open ' || n else 'Tess’s secret ' || n end, n % 2 = 1
       from generate_series(1, $2::int) n`,
      [TESS, more * 2],
    );
    const seen: string[] = [];
    let next: string | null = null;
    do {
      const text: string = await (await as(MARA, () => listsOf("tess", next ? `?after=${next}` : ""))).text();
      expect(text).not.toMatch(SECRETS);
      const answer = publicListsAnswerSchema.parse(JSON.parse(text));
      expect(answer.lists.length).toBeLessThanOrEqual(LISTS_API_PAGE_SIZE);
      seen.push(...answer.lists.map((found) => found.id));
      next = answer.next;
    } while (next);
    expect(seen).toEqual([PUBLIC, ...Array.from({ length: more }, (_, i) => id(100 + (i + 1) * 2))]);
  });
});

describe("a list only its owner may read", () => {
  it("answers another person exactly as an id nobody has: the same status, body and headers", async () => {
    const [forPrivate, forNobodys, forNonsense] = [await whole(as(MARA, () => list(PRIVATE))), await whole(list(NOBODYS)), await whole(list("not-a-list"))];
    expect(forPrivate.status).toBe(404);
    expect(JSON.parse(forPrivate.body)).toEqual(NOT_FOUND);
    expect(forPrivate).toEqual(forNobodys);
    expect(forPrivate).toEqual(forNonsense);
  });

  it("gives no word of its name, description, film titles or notes in any answer to another person", async () => {
    const answers = [
      as(MARA, () => list(PRIVATE)),
      list(PRIVATE.toUpperCase()),
      list(PUBLIC),
      listsOf("tess"),
      listsOf("tess", `?after=${id(0)}`),
      listsOf("tess", `?after=${PRIVATE}`),
      listsOf("tess", "?onlyMe=true&only_me=true&all=1"),
      favouritesOf("tess"),
      change(PRIVATE, { onlyMe: false }),
      change(PRIVATE, { name: "Mine now" }),
    ];
    for (const answer of answers) expect(await (await answer).text()).not.toMatch(SECRETS);
  });

  it("is given to its owner, and says it is theirs", async () => {
    const response = await as(TESS, () => list(PRIVATE));
    expect(response.status).toBe(200);
    expect(publicListAnswerSchema.parse(await response.json()).list).toMatchObject({
      id: PRIVATE,
      name: "Tess’s secret",
      yours: true,
      entries: [{ note: "Private note", film: { title: "Solaris" } }],
    });
  });

  it("is not among the lists its owner shows, even when the owner asks: that route is what others are shown", async () => {
    const answer = publicListsAnswerSchema.parse(await (await as(TESS, () => listsOf("tess"))).json());
    expect(answer.lists.map((found) => found.id)).toEqual([PUBLIC]);
    expect(answer.lists[0].yours).toBe(true);
  });

  it("makes a person whose lists are all private answer exactly as a person who made none", async () => {
    await sql("delete from lists where id = $1", [PUBLIC]);
    const withPrivate = await whole(as(MARA, () => listsOf("tess")));
    expect(JSON.parse(withPrivate.body)).toEqual({ lists: [], next: null });
    await sql("delete from lists where user_id = $1", [TESS]);
    expect(await whole(as(MARA, () => listsOf("tess")))).toEqual(withPrivate);
  });

  it("cannot be made public, or changed at all, by anyone but its owner", async () => {
    const before = await everyRowOf(TESS);
    const forPrivate = await whole(as(MARA, () => change(PRIVATE, { onlyMe: false })));
    expect(forPrivate.status).toBe(404);
    expect(forPrivate).toEqual(await whole(as(MARA, () => change(NOBODYS, { onlyMe: false }))));
    expect(await everyRowOf(TESS)).toBe(before);
    expect((await as(MARA, () => list(PRIVATE))).status).toBe(404);
  });
});

describe("making a list public and private again", () => {
  it("lets others read it from the next read on, and is a 404 again on the very next read after it is taken back", async () => {
    expect((await as(MARA, () => list(PRIVATE))).status).toBe(404);

    const opened = await as(TESS, () => change(PRIVATE, { onlyMe: false }));
    expect(opened.status).toBe(200);
    expect((await opened.json()).list).toMatchObject({ id: PRIVATE, onlyMe: false });
    expect((await as(MARA, () => list(PRIVATE))).status).toBe(200);
    expect(publicListsAnswerSchema.parse(await (await as(MARA, () => listsOf("tess"))).json()).lists.map((found) => found.id)).toEqual([PRIVATE, PUBLIC]);

    const nobodys = await whole(as(MARA, () => list(NOBODYS)));
    expect((await (await as(TESS, () => change(PRIVATE, { onlyMe: true }))).json()).list).toMatchObject({ onlyMe: true });
    expect(await whole(as(MARA, () => list(PRIVATE)))).toEqual(nobodys);
    const text = await (await as(MARA, () => listsOf("tess"))).text();
    expect(text).not.toMatch(SECRETS);
    expect(publicListsAnswerSchema.parse(JSON.parse(text)).lists.map((found) => found.id)).toEqual([PUBLIC]);
  });

  it("changes nothing else about the list", async () => {
    await as(TESS, () => change(PRIVATE, { onlyMe: false }));
    expect(await sql("select name, description, ranked, only_me from lists where id = $1", [PRIVATE])).toEqual([
      { name: "Tess’s secret", description: "Hidden words", ranked: false, only_me: false },
    ]);
  });
});

describe("a person who cannot be shown to the reader", () => {
  it("has no readable list when they have no username, though they made it public, and still reads it themselves", async () => {
    expect(await whole(as(MARA, () => list(NOORS)))).toEqual(await whole(list(NOBODYS)));
    const own = await as(NOOR, () => list(NOORS));
    expect(own.status).toBe(200);
    expect(publicListAnswerSchema.parse(await own.json()).list).toMatchObject({ by: null, yours: true });
    // Once they choose a username, the list they made public can be read.
    await sql("update profiles set username = 'noor' where id = $1", [NOOR]);
    expect(publicListAnswerSchema.parse(await (await as(MARA, () => list(NOORS))).json()).list.by).toEqual({ username: "noor", displayName: "Noor" });
  });

  it.each([
    ["the reader blocked the owner", MARA, TESS],
    ["the owner blocked the reader", TESS, MARA],
  ])("answers every route exactly as for nobody when %s", async (_, blocker, blocked) => {
    const nobodysList = await whole(as(MARA, () => list(NOBODYS)));
    const nobodysLists = await whole(listsOf("nobody_here"));
    const nobodysFavourites = await whole(favouritesOf("nobody_here"));
    expect(JSON.parse(nobodysLists.body)).toEqual(NO_PERSON);
    expect(JSON.parse(nobodysFavourites.body)).toEqual(NO_PERSON);
    expect([nobodysLists.status, nobodysFavourites.status]).toEqual([404, 404]);

    await block(blocker, blocked);
    expect(await whole(as(MARA, () => list(PUBLIC)))).toEqual(nobodysList);
    expect(await whole(as(MARA, () => listsOf("tess")))).toEqual(nobodysLists);
    expect(await whole(as(MARA, () => favouritesOf("tess")))).toEqual(nobodysFavourites);
    // The owner still reads their own.
    expect((await as(TESS, () => list(PUBLIC))).status).toBe(200);
  });

  it("answers text that could never be a username exactly as a username nobody has", async () => {
    const nobodysLists = await whole(listsOf("nobody_here"));
    const nobodysFavourites = await whole(favouritesOf("nobody_here"));
    for (const typed of ["a", "' or 1=1 --", "tess/../mara", TESS, "x".repeat(200)]) {
      expect(await whole(listsOf(typed))).toEqual(nobodysLists);
      expect(await whole(favouritesOf(typed))).toEqual(nobodysFavourites);
    }
  });

  it("refuses an `after` that is not a list's id", async () => {
    const response = await listsOf("tess", "?after=1");
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Check what you sent." });
  });
});

describe("favourites", () => {
  it("are given to another person in the owner's order, with no account id", async () => {
    await sql("insert into favourites (user_id, film_id, position) select $1, id, 1 from films where tmdb_id = $2", [TESS, SOLARIS]);
    const text = await (await as(MARA, () => favouritesOf("tess"))).text();
    expect(publicFavouritesAnswerSchema.parse(JSON.parse(text)).favourites.map((film) => film.tmdbId)).toEqual([STALKER, SOLARIS]);
    expect(Object.keys(JSON.parse(text))).toEqual(["favourites"]);
    expect(text).not.toMatch(ACCOUNT);
  });

  it("of a person with no favourites are an empty row, not a 404", async () => {
    const response = await as(TESS, () => favouritesOf("mara"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ favourites: [] });
  });

  it("of a person with no username cannot be asked for by any name", async () => {
    const nobodys = await whole(favouritesOf("nobody_here"));
    for (const typed of [NOOR, "noor", "null", "undefined", ""]) expect(await whole(favouritesOf(typed))).toEqual(nobodys);
  });
});

describe("no answer to another person holds an account id", () => {
  it("in any answer of these routes, found or not", async () => {
    await as(TESS, () => change(PRIVATE, { onlyMe: false }));
    const answers = [list(PUBLIC), list(PRIVATE), list(NOORS), list(NOBODYS), listsOf("tess"), listsOf("mara"), listsOf("nobody_here"), favouritesOf("tess"), favouritesOf("nobody_here")];
    for (const answer of as(MARA, () => answers)) {
      const text = await (await answer).text();
      expect(text).not.toMatch(ACCOUNT);
      expect(text).not.toContain(MARA);
    }
  });
});

describe("the rule for a public list", () => {
  it("is the same in SQL and in TypeScript for every mix of the three things it reads", async () => {
    const seen: { onlyMe: boolean; ownerUsername: string | null; blocked: boolean; publicInSql: boolean }[] = [];
    for (const onlyMe of [true, false]) {
      for (const username of ["tess", null]) {
        for (const blockOf of ["none", "by reader", "by owner"] as const) {
          await sql("delete from blocks");
          await sql("update profiles set username = $2 where id = $1", [TESS, username]);
          await sql("update lists set only_me = $2 where id = $1", [PUBLIC, onlyMe]);
          if (blockOf === "by reader") await block(MARA, TESS);
          if (blockOf === "by owner") await block(TESS, MARA);

          const [row] = await database
            .select({
              onlyMe: lists.onlyMe,
              ownerUsername: profiles.username,
              blocked: fragment<boolean>`exists (select 1 from ${blocks})`,
              publicInSql: listIsPublicTo(MARA),
            })
            .from(lists)
            .innerJoin(profiles, eq(profiles.id, lists.userId))
            .where(eq(lists.id, PUBLIC));
          seen.push(row);
          const { publicInSql, ...read } = row;
          expect(isListPublic(read), JSON.stringify(row)).toBe(publicInSql);
          // And the route agrees with both.
          expect((await as(MARA, () => list(PUBLIC))).status, JSON.stringify(row)).toBe(publicInSql ? 200 : 404);
        }
      }
    }
    expect(seen).toHaveLength(12);
    // Exactly one mix is public: not "only me", an owner with a username, and no block.
    expect(seen.filter((row) => row.publicInSql)).toEqual([{ onlyMe: false, ownerUsername: "tess", blocked: false, publicInSql: true }]);
  });
});

describe("what other people can never be given", () => {
  /** Every route file under a folder. */
  async function routeFiles(folder: string): Promise<string[]> {
    const found: string[] = [];
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      if (entry.isDirectory()) found.push(...(await routeFiles(`${folder}/${entry.name}`)));
      else if (entry.name === "route.ts") found.push(`${folder}/${entry.name}`);
    }
    return found;
  }

  it("a person's own lists and favourites are read by account only under /me, and everything else goes through the public rule", async () => {
    const files = await routeFiles("app/api/v1");
    expect(files.length).toBeGreaterThan(10);
    for (const file of files.filter((file) => !file.startsWith("app/api/v1/me/"))) {
      const code = await readFile(file, "utf8");
      expect(code, file).not.toMatch(/lib\/lists\/database|lib\/saved\/database/);
      expect(code, file).not.toMatch(/listFavourites|setFavourites/);
    }
  });
});

describe("rate limits", () => {
  const TOO_MANY = /^That’s too many in a short time\. Try again in \d+ (second|minute|hour)s?\.$/;

  /** A 429 in the shape of every other refusal, that says when to try again in words and in the header. */
  async function expectTooMany(response: Response, stretchSeconds: number): Promise<void> {
    expect(response.status).toBe(429);
    const wait = Number(response.headers.get("Retry-After"));
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(stretchSeconds);
    expect(await response.json()).toEqual({ error: expect.stringMatching(TOO_MANY) });
  }

  it("stops reading other people's lists and favourites at the limit, and leaves another reader alone", async () => {
    await fillLimit(database, "people-read", MARA);
    for (const response of await Promise.all(as(MARA, () => [list(PUBLIC), listsOf("tess"), favouritesOf("tess")]))) {
      await expectTooMany(response, RATE_LIMITS["people-read"].seconds);
    }
    expect((await as(TESS, () => list(PUBLIC))).status).toBe(200);
  });

  it("answers the same 429 for a public list, a private one, an id nobody has, and a person who is not there", async () => {
    await fillLimit(database, "people-read", MARA);
    const answers = [];
    for (const send of [() => list(PUBLIC), () => list(PRIVATE), () => list(NOBODYS), () => list("not-a-list"), () => listsOf("tess"), () => listsOf("nobody_here"), () => favouritesOf("nobody_here")]) {
      const { status, body } = await whole(as(MARA, send));
      answers.push({ status, body });
    }
    expect(answers[0].status).toBe(429);
    for (const answer of answers) expect(answer).toEqual(answers[0]);
  });

  it("lets the last read under the limit through, and stops the next", async () => {
    await fillLimit(database, "people-read", MARA, 1);
    expect((await as(MARA, () => list(PUBLIC))).status).toBe(200);
    await expectTooMany(await list(PUBLIC), RATE_LIMITS["people-read"].seconds);
  });

  it("counts a read that finds nothing, so ids and usernames cannot be tried without end", async () => {
    await fillLimit(database, "people-read", MARA, 2);
    expect((await as(MARA, () => list(NOBODYS))).status).toBe(404);
    expect((await listsOf("nobody_here")).status).toBe(404);
    await expectTooMany(await list(NOBODYS), RATE_LIMITS["people-read"].seconds);
  });

  it("is apart from reading your own account, and from changing your own lists", async () => {
    await fillLimit(database, "people-read", TESS);
    expect((await as(TESS, () => change(PRIVATE, { ranked: true }))).status).toBe(200);
    await fillLimit(database, "lists-write", TESS);
    await expectTooMany(await as(TESS, () => change(PRIVATE, { onlyMe: false })), RATE_LIMITS["lists-write"].seconds);
    expect(await sql("select only_me from lists where id = $1", [PRIVATE])).toEqual([{ only_me: true }]);
  });
});
