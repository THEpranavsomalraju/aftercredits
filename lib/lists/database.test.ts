import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LISTS_API_PAGE_SIZE, LISTS_MAX } from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { madeUpTmdbFilm, testTmdb, tmdbSays } from "@/lib/tmdb/test-tmdb";
import { addList, changeList, listLists, removeList, setListFilms } from "./database";
import { accountListSchema, listFilmsSchema, newListSchema } from "./wire";

// These run against a real Postgres with our real migrations in it. Two people, Tess and Mara, keep lists, and
// most tests end by proving that what one of them did left the other's rows exactly as they were.

const test = vi.hoisted(() => ({}) as { database: TestDatabase });
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  getDatabase: () => test.database,
}));

const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";
const STALKER = 1398;
const SOLARIS = 593;
const MIRROR = 1396;
/** A film nobody added and TMDB does not have, so no row stands for it and none can. */
const NO_SUCH_FILM = 999;
/** A film nobody added yet, which TMDB has. */
const NEW_FILM = 27205;
/** A film nobody added yet, on a day when TMDB fails for it. */
const FILM_TMDB_FAILS_FOR = 503;

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const newList = (n: number, more: Record<string, unknown> = {}) => newListSchema.parse({ id: id(n), name: `List ${n}`, ...more });
const filmsOf = (films: unknown[]) => listFilmsSchema.parse({ films }).films;

let tmdb: ReturnType<typeof testTmdb>;
let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;

/** Every list one person has and every film in them, every column, as text. Two of these are equal only when nothing at all changed. */
async function rowsOf(person: string): Promise<string> {
  const [found] = await sql<{ rows: string }>(
    `select coalesce(jsonb_agg(to_jsonb(lists) || jsonb_build_object('films',
       (select jsonb_agg(to_jsonb(list_films) order by position) from list_films where list_id = lists.id)) order by lists.id)::text, 'no rows') as rows
     from lists where user_id = $1`,
    [person],
  );
  return found.rows;
}

const everyList = async (person: string) => {
  const all = [];
  let after: string | undefined;
  do {
    const page = await listLists(person, after);
    all.push(...page.lists);
    after = page.next ?? undefined;
  } while (after);
  return all;
};

beforeAll(async () => {
  database = test.database = await testDatabase();
  await addAccount(database, TESS);
  await addAccount(database, MARA);
  await addFilm(database, STALKER, { title: "Stalker", year: 1979, posterPath: "/stalker.jpg", accent: "#a1b2c3" });
  await addFilm(database, SOLARIS, { title: "Solaris" });
  await addFilm(database, MIRROR, { title: "Mirror" });
});

beforeEach(async () => {
  // Deleting a profile takes the person's lists with it.
  await sql("delete from profiles");
  await sql("delete from films where tmdb_id not in ($1, $2, $3)", [STALKER, SOLARIS, MIRROR]);

  tmdb = testTmdb();
  tmdb.answer = (tmdbId) => {
    if (tmdbId === NO_SUCH_FILM) return tmdbSays(404);
    if (tmdbId === FILM_TMDB_FAILS_FOR) return tmdbSays(503);
    return Response.json(madeUpTmdbFilm(tmdbId));
  };
  vi.stubEnv("TMDB_READ_TOKEN", "test-token");
  vi.stubGlobal("fetch", tmdb.fetch);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("addList", () => {
  it("makes a list that only its owner can read, and gives it back as the screens draw it", async () => {
    const added = await addList(TESS, newList(1, { name: "  Slow   cinema ", description: " Long takes. ", ranked: true, createdAt: "2026-11-02T19:30:00.000Z" }));
    expect(added).toMatchObject({
      made: true,
      list: { id: id(1), name: "Slow cinema", description: "Long takes.", ranked: true, onlyMe: true, createdAt: "2026-11-02T19:30:00.000Z", entries: [] },
    });
    const { list } = added as { list: unknown };
    expect(accountListSchema.parse(list)).toEqual(list);
    expect(await sql("select only_me from lists")).toEqual([{ only_me: true }]);
  });

  it("answers with the row the database saved, not with what was sent", async () => {
    await database.$client.exec(`
      create function named_by_the_database() returns trigger language plpgsql as $$
      begin new.name := 'Named by the database'; return new; end $$;
      create trigger named_by_the_database before insert on lists for each row execute function named_by_the_database();`);
    try {
      const added = await addList(TESS, newList(1));
      expect(added).toMatchObject({ list: { name: "Named by the database" } });
    } finally {
      await database.$client.exec("drop trigger named_by_the_database on lists; drop function named_by_the_database();");
    }
  });

  it("makes the same list once, and answers the second send with the list that was there, untouched", async () => {
    await addList(TESS, newList(1));
    await setListFilms(TESS, id(1), filmsOf([{ tmdbId: STALKER, note: "First." }]));
    const before = await rowsOf(TESS);

    const again = await addList(TESS, newList(1, { name: "Another name", ranked: true }));
    expect(again).toMatchObject({ made: false, list: { name: "List 1", ranked: false, entries: [{ note: "First." }] } });
    expect(await rowsOf(TESS)).toBe(before);
  });

  it("refuses an id that is Mara's list, says nothing about it, and changes nothing of hers", async () => {
    await addList(MARA, newList(1, { name: "Mara's own" }));
    await setListFilms(MARA, id(1), filmsOf([{ tmdbId: STALKER, note: "Hers." }]));
    const before = await rowsOf(MARA);

    expect(await addList(TESS, newList(1, { name: "Mine now" }))).toBe("taken");
    expect(await rowsOf(MARA)).toBe(before);
    expect(await rowsOf(TESS)).toBe("no rows");
  });

  it("never keeps a moment later than the server's clock", async () => {
    const added = await addList(TESS, newList(1, { createdAt: "2999-01-01T00:00:00.000Z" }));
    const { list } = added as { list: { createdAt: string } };
    expect(Math.abs(Date.parse(list.createdAt) - Date.now())).toBeLessThan(60_000);
  });

  it(`refuses list ${LISTS_MAX + 1}, and still answers for a list that is already there`, async () => {
    for (let n = 1; n <= LISTS_MAX; n++) expect(await addList(TESS, newList(n))).toMatchObject({ made: true });
    expect(await addList(TESS, newList(LISTS_MAX + 1))).toBe("full");
    expect(await addList(TESS, newList(3))).toMatchObject({ made: false, list: { id: id(3) } });
    // Mara's lists are counted apart.
    expect(await addList(MARA, newList(100))).toMatchObject({ made: true });
    expect((await everyList(TESS)).length).toBe(LISTS_MAX);
  });
});

describe("listLists", () => {
  it(`gives ${LISTS_API_PAGE_SIZE} lists a page in order of id, and every list once across the pages`, async () => {
    const made = LISTS_API_PAGE_SIZE * 2 + 1;
    for (let n = made; n >= 1; n--) await addList(TESS, newList(n));
    await addList(MARA, newList(500));

    const first = await listLists(TESS);
    expect(first.lists.map((list) => list.id)).toEqual(Array.from({ length: LISTS_API_PAGE_SIZE }, (_, i) => id(i + 1)));
    expect(first.next).toBe(id(LISTS_API_PAGE_SIZE));
    const all = await everyList(TESS);
    expect(all.map((list) => list.id)).toEqual(Array.from({ length: made }, (_, i) => id(i + 1)));
  });

  it("says there is no next page when the last page is exactly full, and gives a person with no lists none", async () => {
    for (let n = 1; n <= LISTS_API_PAGE_SIZE; n++) await addList(TESS, newList(n));
    expect((await listLists(TESS)).next).toBeNull();
    expect(await listLists(MARA)).toEqual({ lists: [], next: null });
    expect(await sql("select id from profiles where id = $1", [MARA])).toEqual([]);
  });

  it("never gives Tess a list of Mara's, whatever page she asks for", async () => {
    await addList(MARA, newList(5, { name: "Mara's own" }));
    await addList(TESS, newList(9));
    expect(JSON.stringify(await listLists(TESS))).not.toContain("Mara");
    expect(JSON.stringify(await listLists(TESS, id(1)))).not.toContain("Mara");
    expect(JSON.stringify(await listLists(TESS, id(4)))).not.toContain(id(5));
  });
});

describe("changeList and removeList", () => {
  it("changes only what was sent, and stamps the list", async () => {
    await addList(TESS, newList(1, { description: "Kept.", createdAt: "2026-01-01T00:00:00.000Z" }));
    await sql("update lists set updated_at = '2026-01-01T00:00:00Z'");
    const changed = await changeList(TESS, id(1), { name: "Renamed" });
    expect(changed).toMatchObject({ name: "Renamed", description: "Kept.", ranked: false, onlyMe: true, createdAt: "2026-01-01T00:00:00.000Z" });
    expect(Date.parse(changed!.updatedAt)).toBeGreaterThan(Date.parse("2026-06-01T00:00:00Z"));
    expect(await changeList(TESS, id(1), { description: "", ranked: true })).toMatchObject({ name: "Renamed", description: "", ranked: true });
  });

  it("finds no list of Mara's for Tess, exactly as an id nobody has, and leaves Mara's rows as they were", async () => {
    await addList(MARA, newList(1));
    await setListFilms(MARA, id(1), filmsOf([{ tmdbId: STALKER, note: "Hers." }]));
    const before = await rowsOf(MARA);

    expect(await changeList(TESS, id(1), { name: "Mine now" })).toBeNull();
    expect(await changeList(TESS, id(2), { name: "Mine now" })).toBeNull();
    expect(await removeList(TESS, id(1))).toBeNull();
    expect(await removeList(TESS, id(2))).toBeNull();
    expect(await setListFilms(TESS, id(1), filmsOf([{ tmdbId: SOLARIS }]))).toBeNull();
    expect(await setListFilms(TESS, id(2), filmsOf([{ tmdbId: SOLARIS }]))).toBeNull();
    expect(await rowsOf(MARA)).toBe(before);
  });

  it("deletes a list and its films, and only that list", async () => {
    await addList(TESS, newList(1));
    await addList(TESS, newList(2));
    await setListFilms(TESS, id(1), filmsOf([{ tmdbId: STALKER }]));
    await setListFilms(TESS, id(2), filmsOf([{ tmdbId: STALKER }]));
    expect(await removeList(TESS, id(1))).toBe(id(1));
    expect(await removeList(TESS, id(1))).toBeNull();
    expect(await sql("select list_id from list_films")).toEqual([{ list_id: id(2) }]);
  });
});

describe("setListFilms", () => {
  const tmdbIds = (saved: Awaited<ReturnType<typeof setListFilms>>) => saved?.list.entries.map((entry) => entry.film.tmdbId);

  it("leaves the list holding exactly the films sent, in that order, with their notes, in places with no gaps", async () => {
    await addList(TESS, newList(1));
    await setListFilms(TESS, id(1), filmsOf([{ tmdbId: STALKER, note: "One." }, { tmdbId: SOLARIS }, { tmdbId: MIRROR, note: "Three." }]));
    const saved = await setListFilms(TESS, id(1), filmsOf([{ tmdbId: MIRROR, note: " Now first. " }, { tmdbId: STALKER, note: "" }]));
    expect(tmdbIds(saved)).toEqual([MIRROR, STALKER]);
    expect(saved?.list.entries.map((entry) => entry.note)).toEqual(["Now first.", ""]);
    expect(saved?.notSaved).toEqual([]);
    expect(await sql("select position from list_films order by position")).toEqual([{ position: 0 }, { position: 1 }]);
    expect(accountListSchema.parse(saved?.list)).toEqual(saved?.list);
    expect(saved?.list.entries[1].film).toMatchObject({ filmId: "tmdb-1398", title: "Stalker", year: 1979, inCatalogue: true, poster: "https://image.tmdb.org/t/p/w500/stalker.jpg" });
  });

  it("can turn a whole list around, and empty it", async () => {
    await addList(TESS, newList(1));
    await setListFilms(TESS, id(1), filmsOf([{ tmdbId: STALKER }, { tmdbId: SOLARIS }, { tmdbId: MIRROR }]));
    expect(tmdbIds(await setListFilms(TESS, id(1), filmsOf([{ tmdbId: MIRROR }, { tmdbId: SOLARIS }, { tmdbId: STALKER }])))).toEqual([MIRROR, SOLARIS, STALKER]);
    expect(tmdbIds(await setListFilms(TESS, id(1), []))).toEqual([]);
    expect(await sql("select 1 from list_films")).toEqual([]);
  });

  it("keeps the moment a film was added when it stays, takes the one sent for a new film, and never a moment that has not happened", async () => {
    await addList(TESS, newList(1));
    await setListFilms(TESS, id(1), filmsOf([{ tmdbId: STALKER, addedAt: "2026-03-01T10:00:00.000Z" }]));
    const saved = await setListFilms(
      TESS,
      id(1),
      filmsOf([
        { tmdbId: SOLARIS, addedAt: "2999-01-01T00:00:00.000Z" },
        { tmdbId: STALKER, addedAt: "2026-09-09T09:09:09.000Z" },
      ]),
    );
    expect(saved?.list.entries[1].addedAt).toBe("2026-03-01T10:00:00.000Z");
    expect(Math.abs(Date.parse(saved!.list.entries[0].addedAt) - Date.now())).toBeLessThan(60_000);
  });

  it("stamps the list when its films change", async () => {
    await addList(TESS, newList(1));
    await sql("update lists set updated_at = '2026-01-01T00:00:00Z'");
    const saved = await setListFilms(TESS, id(1), filmsOf([{ tmdbId: STALKER }]));
    expect(Date.parse(saved!.list.updatedAt)).toBeGreaterThan(Date.parse("2026-06-01T00:00:00Z"));
  });

  it("saves a film we do not have from TMDB first, and leaves out and names the ones it cannot load", async () => {
    await addList(TESS, newList(1));
    const saved = await setListFilms(
      TESS,
      id(1),
      filmsOf([{ tmdbId: NO_SUCH_FILM }, { tmdbId: NEW_FILM, note: "New." }, { tmdbId: FILM_TMDB_FAILS_FOR }, { tmdbId: STALKER }]),
    );
    expect(tmdbIds(saved)).toEqual([NEW_FILM, STALKER]);
    expect(saved?.notSaved).toEqual([
      { tmdbId: NO_SUCH_FILM, reason: "film-not-found" },
      { tmdbId: FILM_TMDB_FAILS_FOR, reason: "film-unavailable" },
    ]);
    expect(await sql("select position from list_films order by position")).toEqual([{ position: 0 }, { position: 1 }]);
  });

  it("asks TMDB for nothing when the list is not the person's", async () => {
    await addList(MARA, newList(1));
    expect(await setListFilms(TESS, id(1), filmsOf([{ tmdbId: NEW_FILM }]))).toBeNull();
    expect(tmdb.asked).toEqual([]);
    expect(await sql("select 1 from films where tmdb_id = $1", [NEW_FILM])).toEqual([]);
  });

  it("answers with the rows the database saved, not with what was sent", async () => {
    await database.$client.exec(`
      create function noted_by_the_database() returns trigger language plpgsql as $$
      begin new.note := 'Noted by the database'; return new; end $$;
      create trigger noted_by_the_database before insert on list_films for each row execute function noted_by_the_database();`);
    try {
      await addList(TESS, newList(1));
      const saved = await setListFilms(TESS, id(1), filmsOf([{ tmdbId: STALKER, note: "Sent." }]));
      expect(saved?.list.entries[0].note).toBe("Noted by the database");
    } finally {
      await database.$client.exec("drop trigger noted_by_the_database on list_films; drop function noted_by_the_database();");
    }
  });
});
