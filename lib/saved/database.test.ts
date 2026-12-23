import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SAVED_FILMS_MAX, SAVED_TITLE_MAX_CHARS } from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { madeUpTmdbFilm, testTmdb, tmdbSays } from "@/lib/tmdb/test-tmdb";
import { addSavedFilm, listSavedFilms, removeSavedFilm } from "./database";
import { savedFilmSchema } from "./model";

// These run against a real Postgres with our real migrations in it. Two people, Tess and Mara, save films, and
// most tests end by proving that what one of them did left the other's rows exactly as they were.

const test = vi.hoisted(() => ({}) as { database: TestDatabase });
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  getDatabase: () => test.database,
}));

const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";
/** A film nobody added and TMDB does not have, so no row stands for it and none can. */
const NO_SUCH_FILM = 999;
/** A film nobody added yet, which TMDB has. */
const NEW_FILM = 27205;
/** A film nobody added yet, on a day when TMDB fails for it. */
const FILM_TMDB_FAILS_FOR = 503;

/** Stands in for TMDB. Nothing here reaches the real one. */
let tmdb: ReturnType<typeof testTmdb>;

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;

/** Every row one person has in saved_films, every column, as text. Two of these are equal only when nothing at all changed. */
async function rowsOf(person: string): Promise<string> {
  const [found] = await sql<{ rows: string }>(
    "select coalesce(jsonb_agg(to_jsonb(saved_films) order by film_id)::text, 'no rows') as rows from saved_films where user_id = $1",
    [person],
  );
  return found.rows;
}

const savedCount = async (person: string) => (await sql<{ n: number }>("select count(*)::int as n from saved_films where user_id = $1", [person]))[0].n;

/** Fills a person's list with made-up films until it holds `films` of them. */
async function fill(person: string, films: number): Promise<void> {
  await sql("insert into profiles (id) values ($1) on conflict do nothing", [person]);
  await sql("insert into films (tmdb_id, title) select 100000 + n, 'Filler ' || n from generate_series(1, $1::int) n on conflict do nothing", [films]);
  await sql("insert into saved_films (user_id, film_id) select $1, id from films where tmdb_id between 100001 and 100000 + $2::int", [person, films]);
}

beforeAll(async () => {
  database = test.database = await testDatabase();
  await addAccount(database, TESS);
  await addAccount(database, MARA);
  await addFilm(database, 1398, { title: "Stalker", year: 1979, posterPath: "/stalker.jpg", accent: "#a1b2c3" });
  await addFilm(database, 593);
  await sql("update films set runtime = 162, release_date = '1979-05-25' where tmdb_id = 1398");
});

beforeEach(async () => {
  // Deleting a profile takes what the person saved with it.
  await sql("delete from profiles");
  await sql("delete from films where tmdb_id not in (1398, 593)");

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

describe("addSavedFilm", () => {
  it("saves a film and gives it back as the screens draw it, from the film's own row", async () => {
    const added = await addSavedFilm(TESS, { tmdbId: 1398, savedAt: "2026-11-02T19:30:00.000Z" });
    expect(added).toEqual({
      made: true,
      film: {
        filmId: "tmdb-1398",
        tmdbId: 1398,
        savedAt: "2026-11-02T19:30:00.000Z",
        title: "Stalker",
        inCatalogue: true,
        year: 1979,
        runtime: 162,
        releaseDate: "1979-05-25",
        poster: "https://image.tmdb.org/t/p/w500/stalker.jpg",
        accent: "#a1b2c3",
      },
    });
    // It is a saved film by the screens' own rules, so no screen needs a new type.
    const { film } = added as { film: unknown };
    expect(savedFilmSchema.parse(film)).toEqual(film);
  });

  it("leaves out what the film's row does not have", async () => {
    const added = await addSavedFilm(TESS, { tmdbId: 593 });
    expect(added).toMatchObject({ made: true });
    const { film } = added as { film: Record<string, unknown> };
    expect(Object.keys(film).sort()).toEqual(["filmId", "inCatalogue", "savedAt", "title", "tmdbId"]);
    expect(savedFilmSchema.safeParse(film).success).toBe(true);
  });

  it("gives the moment of saving from the database's own clock when none is sent", async () => {
    const added = await addSavedFilm(TESS, { tmdbId: 1398 });
    const { film } = added as { film: { savedAt: string } };
    expect(film.savedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(Math.abs(Date.parse(film.savedAt) - Date.now())).toBeLessThan(60_000);
  });

  it("never keeps a moment that has not happened yet", async () => {
    const added = await addSavedFilm(TESS, { tmdbId: 1398, savedAt: "2999-01-01T00:00:00.000Z" });
    const { film } = added as { film: { savedAt: string } };
    expect(Date.parse(film.savedAt)).toBeLessThanOrEqual(Date.now());
  });

  it("answers with the row the database holds, not with what was sent", async () => {
    // The database changes the moment on its way in, which no request asked for.
    await database.$client.exec(`
      create function saved_a_day_earlier() returns trigger language plpgsql as $$
      begin new.saved_at := new.saved_at - interval '1 day'; return new; end $$;
      create trigger saved_a_day_earlier before insert on saved_films for each row execute function saved_a_day_earlier();`);
    try {
      const added = await addSavedFilm(TESS, { tmdbId: 1398, savedAt: "2026-11-02T19:30:00.000Z" });
      expect(added).toMatchObject({ film: { savedAt: "2026-11-01T19:30:00.000Z" } });
    } finally {
      await database.$client.exec("drop trigger saved_a_day_earlier on saved_films; drop function saved_a_day_earlier();");
    }
  });

  it("saves a film once: the second time gives the row that was there, untouched", async () => {
    await addSavedFilm(TESS, { tmdbId: 1398, savedAt: "2026-11-02T19:30:00.000Z" });
    const before = await rowsOf(TESS);

    const again = await addSavedFilm(TESS, { tmdbId: 1398, savedAt: "2026-12-01T08:00:00.000Z" });
    expect(again).toMatchObject({ made: false, film: { tmdbId: 1398, savedAt: "2026-11-02T19:30:00.000Z" } });
    expect(await rowsOf(TESS)).toBe(before);
    expect(await savedCount(TESS)).toBe(1);
  });

  it("makes the person's profile row when they have none yet", async () => {
    expect(await sql("select 1 from profiles where id = $1", [TESS])).toHaveLength(0);
    expect(await addSavedFilm(TESS, { tmdbId: 1398 })).toMatchObject({ made: true });
    expect(await sql("select 1 from profiles where id = $1", [TESS])).toHaveLength(1);
  });

  it("saves a film we do not have yet from TMDB first", async () => {
    const added = await addSavedFilm(TESS, { tmdbId: NEW_FILM });
    expect(added).toMatchObject({ made: true, film: { filmId: `tmdb-${NEW_FILM}`, tmdbId: NEW_FILM, title: `Made-up film ${NEW_FILM}`, year: 1979 } });
    expect(tmdb.asked).toEqual([NEW_FILM]);
  });

  it("says a film TMDB does not have was not found, and writes nothing of the person's", async () => {
    expect(await addSavedFilm(TESS, { tmdbId: NO_SUCH_FILM })).toBe("film-not-found");
    expect(await sql("select 1 from profiles where id = $1", [TESS])).toHaveLength(0);
    expect(await savedCount(TESS)).toBe(0);
  });

  it("says a film could not be loaded when TMDB fails, and writes nothing of the person's", async () => {
    expect(await addSavedFilm(TESS, { tmdbId: FILM_TMDB_FAILS_FOR })).toBe("film-unavailable");
    expect(await sql("select 1 from profiles where id = $1", [TESS])).toHaveLength(0);
    expect(await savedCount(TESS)).toBe(0);
  });

  it("refuses the film over SAVED_FILMS_MAX, and still answers for a film already on the full list", async () => {
    await fill(TESS, SAVED_FILMS_MAX - 1);
    expect(await addSavedFilm(TESS, { tmdbId: 1398 })).toMatchObject({ made: true });
    expect(await addSavedFilm(TESS, { tmdbId: 593 })).toBe("full");
    expect(await savedCount(TESS)).toBe(SAVED_FILMS_MAX);
    // Sending a saved film again is not a new film, so a full list does not refuse it.
    expect(await addSavedFilm(TESS, { tmdbId: 1398 })).toMatchObject({ made: false });
    // One person's full list is nothing to another person.
    expect(await addSavedFilm(MARA, { tmdbId: 593 })).toMatchObject({ made: true });
  });

  it("cuts a title longer than a saved film may carry", async () => {
    await sql("insert into films (tmdb_id, title) values (777, repeat('a', $1::int))", [SAVED_TITLE_MAX_CHARS + 50]);
    const added = await addSavedFilm(TESS, { tmdbId: 777 });
    const { film } = added as { film: { title: string } };
    expect(film.title).toHaveLength(SAVED_TITLE_MAX_CHARS);
    expect(savedFilmSchema.safeParse(film).success).toBe(true);
  });
});

describe("listSavedFilms", () => {
  it("gives the person's films newest saved first, each one a saved film by the screens' rules", async () => {
    await addSavedFilm(TESS, { tmdbId: 593, savedAt: "2026-10-01T10:00:00.000Z" });
    await addSavedFilm(TESS, { tmdbId: 1398, savedAt: "2026-12-01T10:00:00.000Z" });
    await addSavedFilm(TESS, { tmdbId: NEW_FILM, savedAt: "2026-11-01T10:00:00.000Z" });

    const films = await listSavedFilms(TESS);
    expect(films.map((film) => film.tmdbId)).toEqual([1398, NEW_FILM, 593]);
    for (const film of films) expect(savedFilmSchema.parse(film)).toEqual(film);
  });

  it("is empty for a person who saved nothing, and for a person with no profile row", async () => {
    await addSavedFilm(MARA, { tmdbId: 1398 });
    expect(await listSavedFilms(TESS)).toEqual([]);
  });

  it("never gives one person what another saved", async () => {
    await addSavedFilm(TESS, { tmdbId: 1398 });
    await addSavedFilm(MARA, { tmdbId: 593 });

    expect((await listSavedFilms(TESS)).map((film) => film.tmdbId)).toEqual([1398]);
    expect((await listSavedFilms(MARA)).map((film) => film.tmdbId)).toEqual([593]);
    // Nothing in an answer names a person at all.
    expect(JSON.stringify(await listSavedFilms(TESS))).not.toMatch(new RegExp(`${TESS}|${MARA}`));
  });

  it("holds a whole full list in one read", async () => {
    await fill(TESS, SAVED_FILMS_MAX);
    expect(await listSavedFilms(TESS)).toHaveLength(SAVED_FILMS_MAX);
  });
});

describe("removeSavedFilm", () => {
  it("takes the film off the person's list and gives its TMDB id", async () => {
    await addSavedFilm(TESS, { tmdbId: 1398 });
    await addSavedFilm(TESS, { tmdbId: 593 });

    expect(await removeSavedFilm(TESS, 1398)).toBe(1398);
    expect((await listSavedFilms(TESS)).map((film) => film.tmdbId)).toEqual([593]);
  });

  it("gives null for a film that was not on the list, and for a film we have no row for, without asking TMDB", async () => {
    await addSavedFilm(TESS, { tmdbId: 1398 });
    expect(await removeSavedFilm(TESS, 593)).toBeNull();
    expect(await removeSavedFilm(TESS, NEW_FILM)).toBeNull();
    expect(tmdb.asked).toEqual([]);
    expect(await savedCount(TESS)).toBe(1);
  });

  it("is safe to send twice", async () => {
    await addSavedFilm(TESS, { tmdbId: 1398 });
    expect(await removeSavedFilm(TESS, 1398)).toBe(1398);
    expect(await removeSavedFilm(TESS, 1398)).toBeNull();
  });

  it("leaves another person's saved film exactly as it was", async () => {
    await addSavedFilm(MARA, { tmdbId: 1398, savedAt: "2026-11-02T19:30:00.000Z" });
    const before = await rowsOf(MARA);

    // Tess never saved it, so for her there is nothing to remove. Mara's row is not hers to reach.
    expect(await removeSavedFilm(TESS, 1398)).toBeNull();
    await addSavedFilm(TESS, { tmdbId: 1398 });
    expect(await removeSavedFilm(TESS, 1398)).toBe(1398);

    expect(await rowsOf(MARA)).toBe(before);
  });

  it("lets a removed film be saved again, as a new save", async () => {
    await addSavedFilm(TESS, { tmdbId: 1398, savedAt: "2026-11-02T19:30:00.000Z" });
    await removeSavedFilm(TESS, 1398);
    expect(await addSavedFilm(TESS, { tmdbId: 1398, savedAt: "2026-12-05T09:00:00.000Z" })).toMatchObject({
      made: true,
      film: { savedAt: "2026-12-05T09:00:00.000Z" },
    });
  });
});
