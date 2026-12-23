import { connect, createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DATABASE_RECONNECT_SECONDS, FILM_REFRESH_AFTER_DAYS } from "@/lib/config";
import { openFilm } from "@/lib/films/database";
import { openProfile, saveProfile } from "@/lib/profile/saved";
import { getDatabase, isAlreadyTaken } from "./index";
import { profiles } from "./schema";

// The other tests use a small Postgres inside Node, through another driver. These use the driver the live site uses,
// because the errors it gives and the way it reconnects are its own. "npm run db:test" starts a full, temporary
// Postgres for them and sets TEST_DATABASE_URL. Without it, as in "npm run check", they are skipped.
const address = process.env.TEST_DATABASE_URL;

// Opening a film asks who is signed in, reads the poster, and leaves work for after the page is sent. None of that is
// the driver's, so it is stood in for here. TMDB is stood in for in the tests themselves.
const later = vi.hoisted(() => [] as (() => Promise<void>)[]);
vi.mock("@/lib/auth/session", () => ({ isSignedIn: async () => true }));
vi.mock("@/lib/tmdb/poster-color", () => ({ posterAccent: async () => "#abcdef" }));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
  after: (work: () => Promise<void>) => void later.push(work),
}));
vi.mock("next/cache", () => ({ cacheLife: () => {} }));

const mara = { username: "mara", displayName: "Mara", about: "", link: "https://mara.example/", pronouns: "she / her", showCounts: false };

describe.skipIf(!address)("the driver the live site uses", () => {
  // Stands between the driver and Postgres, so a test can cut the connection and bring it back.
  let door: Server;
  let port = 0;
  const open = new Set<Socket>();
  const openDoor = () => new Promise<void>((resolve) => door.listen(port, "127.0.0.1", resolve));

  beforeAll(async () => {
    const url = new URL(address!);
    const postgresPort = Number(url.port);
    door = createServer((from) => {
      const to = connect(postgresPort, "127.0.0.1");
      from.pipe(to).pipe(from);
      for (const socket of [from, to]) {
        open.add(socket);
        socket.on("error", () => {}).on("close", () => (from.destroy(), to.destroy()));
      }
    });
    await openDoor();
    port = (door.address() as AddressInfo).port;
    url.port = String(port);
    vi.stubEnv("DATABASE_URL", url.href);
  });

  afterAll(async () => {
    await getDatabase().$client.end();
    door.close();
  });

  /** A new account, as Supabase makes it when a person signs up. */
  async function person(): Promise<string> {
    const [{ id }] = await getDatabase().$client`insert into auth.users (id) values (gen_random_uuid()) returning id`;
    return id;
  }

  it("saves a profile, and says a username is taken when the unique index refuses it", async () => {
    const id = await person();
    expect(await saveProfile(id, mara)).toEqual(mara);
    expect(await openProfile(id)).toEqual(mara);
    expect(await saveProfile(await person(), mara)).toBe("taken");
  });

  it("lets one of many people who send one name at the same moment have it", async () => {
    const people = await Promise.all(Array.from({ length: 12 }, person));
    const outcomes = await Promise.all(people.map((id) => saveProfile(id, { ...mara, username: "reel" })));
    expect(outcomes.filter((outcome) => outcome !== "taken")).toHaveLength(1);
  });

  it("does not call another refusal a taken username", async () => {
    const insert = getDatabase().insert(profiles).values({ id: await person(), username: "Not Allowed" });
    const refused = await insert.catch((error: unknown) => error);
    expect(refused).toMatchObject({ cause: { code: "23514", constraint_name: "profiles_username_allowed" } });
    expect(isAlreadyTaken(refused, "profiles_username_key")).toBe(false);
  });

  describe("saving a film", () => {
    // A made-up film, as TMDB would answer. Wikidata is not asked, because the film names no page there.
    const film = (id: number) => ({
      id,
      title: "A Quiet Orbit",
      release_date: "2019-03-08",
      runtime: 164,
      overview: "",
      genres: [{ name: "Science Fiction" }, { name: "Drama" }],
      poster_path: "/poster.jpg",
      backdrop_path: null,
      credits: {
        crew: [
          { id: 10, job: "Director", name: "Ines Valdarno" },
          { id: 12, job: "Editor", name: "Ed Page" },
        ],
        cast: [{ name: "First Name", order: 0 }],
      },
    });
    const sql = () => getDatabase().$client;

    /** Stands in for TMDB, slowly enough that every request is on its way before the first answer comes. */
    function tmdbAnswers(id: number) {
      const tmdb = vi.fn(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        return Response.json(film(id));
      });
      vi.stubEnv("TMDB_READ_TOKEN", "test-token");
      vi.stubGlobal("fetch", tmdb);
      return tmdb;
    }

    afterEach(() => {
      vi.unstubAllGlobals();
      later.length = 0;
    });

    it("saves one film, with one set of credits and genres, when many people open a new one at the same moment", async () => {
      const id = 900_001;
      tmdbAnswers(id);
      const opened = await Promise.all(Array.from({ length: 12 }, () => openFilm(id)));

      // Everyone gets the same film, and it points at the one row.
      const rows = await sql()`select id from films where tmdb_id = ${id}`;
      expect(rows).toHaveLength(1);
      for (const one of opened) expect(one).toEqual(opened[0]);
      expect(opened[0]).toMatchObject({ rowId: rows[0].id, film: { title: "A Quiet Orbit", director: "Ines Valdarno", genre: "Science Fiction" } });
      expect(await sql()`select 1 from people_credits where film_id = ${rows[0].id}`).toHaveLength(3);
      expect(await sql()`select 1 from film_genres where film_id = ${rows[0].id}`).toHaveLength(2);

      // Read back from the tables, in one query, it is the same film.
      expect(await openFilm(id)).toEqual(opened[0]);
    });

    it("asks TMDB once when many people open an old copy at the same moment", async () => {
      const id = 900_002;
      const tmdb = tmdbAnswers(id);
      await openFilm(id);
      await sql()`update films set updated_at = now() - make_interval(days => ${FILM_REFRESH_AFTER_DAYS + 1}) where tmdb_id = ${id}`;

      await Promise.all(Array.from({ length: 12 }, () => openFilm(id)));
      expect(later).toHaveLength(12);
      await Promise.all(later.splice(0).map((work) => work()));
      expect(tmdb).toHaveBeenCalledTimes(2);

      // The copy is new again, so the next person sets off nothing.
      await openFilm(id);
      expect(later).toEqual([]);
    });
  });

  it("works again right after the database comes back", { timeout: 30_000 }, async () => {
    const id = await person();
    const answered = () => openProfile(id).then(() => true, () => false);
    door.close();
    for (const socket of open) socket.destroy();
    // Long enough for the driver's own growing wait to pass several seconds.
    const outageEnds = Date.now() + 6000;
    while (Date.now() < outageEnds) expect(await answered()).toBe(false);

    await openDoor();
    const back = Date.now();
    while (!(await answered()));
    // One wait, and half a second for a slow machine to connect.
    expect(Date.now() - back).toBeLessThan(DATABASE_RECONNECT_SECONDS * 1000 + 500);
  });
});
