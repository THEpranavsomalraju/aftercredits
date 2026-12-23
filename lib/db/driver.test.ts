import { connect, createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DATABASE_RECONNECT_SECONDS, FILM_REFRESH_AFTER_DAYS } from "@/lib/config";
import { openFilm } from "@/lib/films/database";
import { openProfile, saveProfile } from "@/lib/profile/saved";
import { getDatabase, isAlreadyTaken } from "./index";
import { filmGenres, films, peopleCredits, profiles } from "./schema";

// The other tests use a small Postgres inside Node, through another driver. These use the driver the live site uses,
// because the errors it gives and the way it reconnects are its own. "npm run db:test" starts a full, temporary
// Postgres for them and sets TEST_DATABASE_URL. Without it, as in "npm run check", they are skipped.
const address = process.env.TEST_DATABASE_URL;

// What opening a film needs around it. Nothing here reaches TMDB.
const page = vi.hoisted(() => ({ later: [] as (() => Promise<void>)[], accent: () => null as string | null }));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
  after: (work: () => Promise<void>) => void page.later.push(work),
}));
vi.mock("@/lib/auth/session", () => ({ isSignedIn: async () => true }));
vi.mock("@/lib/tmdb/poster-color", () => ({ posterAccent: async () => page.accent() }));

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

  describe("many people opening one film at the same moment", () => {
    // Each answer names other people, so a film made from two answers would show.
    const tmdb = vi.fn(async () => {
      const answer = tmdb.mock.calls.length;
      const cast = Array.from({ length: 1 + (answer % 3) }, (_, order) => ({ name: `Actor ${order} of answer ${answer}`, order }));
      return Response.json({
        id: 101,
        title: `Answer ${answer}`,
        release_date: "2019-03-08",
        runtime: 100,
        overview: "",
        genres: [{ name: "Drama" }],
        poster_path: "/poster.jpg",
        backdrop_path: null,
        credits: { cast, crew: [] },
      });
    });
    const openMany = () => Promise.all(Array.from({ length: 20 }, () => openFilm(101)));

    beforeAll(() => {
      vi.stubEnv("TMDB_READ_TOKEN", "test-token");
      vi.stubGlobal("fetch", tmdb);
    });
    afterAll(() => void vi.unstubAllGlobals());

    it("saves a new film once, with the cast of one answer", async () => {
      const opened = await openMany();
      expect(new Set(opened.map((film) => film?.rowId)).size).toBe(1);

      const [film, ...others] = await getDatabase().select().from(films);
      expect(others).toEqual([]);
      const cast = await getDatabase().select().from(peopleCredits);
      expect(cast).toHaveLength(1 + (Number(film.title.split(" ")[1]) % 3));
      for (const { name } of cast) expect(name).toMatch(new RegExp(`of answer ${film.title.split(" ")[1]}$`));
      expect(await getDatabase().select().from(filmGenres)).toHaveLength(1);
    });

    it("keeps the color that only one of them got from the poster", async () => {
      // Which one gets it differs per round, because the harm needs two saves to overlap in one order.
      for (let lucky = 1; lucky <= 20; lucky++) {
        await getDatabase().$client`delete from films`;
        let asked = 0;
        page.accent = () => (++asked === lucky ? "#abcdef" : null);
        await openMany();
        expect((await getDatabase().select().from(films))[0].accentHex).toBe("#abcdef");
      }
    });

    it("refreshes an old copy once", async () => {
      await getDatabase().$client`update films set updated_at = now() - make_interval(days => ${FILM_REFRESH_AFTER_DAYS + 1})`;
      tmdb.mockClear();
      await openMany();
      expect(page.later).toHaveLength(20);
      await Promise.all(page.later.splice(0).map((work) => work()));
      expect(tmdb).toHaveBeenCalledTimes(1);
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
