import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SIGNED_IN_AS_HEADER } from "@/lib/api/signed-in-as";
import { entrySchema } from "@/lib/calls/model";
import { recordAnswerSchema, recordBatchAnswerSchema } from "@/lib/calls/wire";
import { RATE_LIMITS, RECORD_BATCH_MAX, RECORD_MAX } from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { madeUpTmdbFilm, testTmdb, tmdbSays } from "@/lib/tmdb/test-tmdb";
import { GET } from "../route";
import { POST } from "./route";

// The two routes for a person's own record, against a real Postgres with our real migrations in it. Only the
// sign-in is made up. Two people, Tess and Mara: whatever Tess sends, Mara's rows must come out exactly as they
// were, and nothing Tess can ask ever answers with a call of Mara's.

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
const RECORD = "http://localhost/api/v1/me/record";
const BATCH = `${RECORD}/batch`;
const STALKER = 1398;
const SOLARIS = 593;
const MIRROR = 1396;
/** A film nobody added and TMDB does not have, so no row stands for it and none can. */
const NO_SUCH_FILM = 999;
/** A film nobody added yet, which TMDB has. */
const NEW_FILM = 27205;
/** A film nobody added yet, on a day when TMDB fails for it. */
const FILM_TMDB_FAILS_FOR = 503;
const CHECK = { error: "Check what you sent." };
const SOMEONE_ELSE = { error: "You’re signed in as someone else in this browser now. Reload the page." };
const MADE = "2026-03-01T10:00:00.000Z";
const RATED = "2026-03-09T21:30:00.000Z";
const GUESS = { value: 4.3, usual: 4.1, from: "everyone" };

let tmdb: ReturnType<typeof testTmdb>;

// The route takes nothing from the request at all, not even its address. Next.js still hands it one, so the tests do too.
const read = (address = RECORD) => (GET as (request: Request) => Promise<Response>)(new Request(address));
/** A write. The header says whose record this browser is showing. `null` leaves it out. */
const sendBody = (body: unknown, showing: string | null = test.signedInAs, address = BATCH) =>
  POST(
    new Request(address, {
      method: "POST",
      headers: showing === null ? {} : { [SIGNED_IN_AS_HEADER]: showing },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
const keep = (entries: unknown, showing?: string | null) => sendBody({ keep: entries }, showing);
const remove = (films: unknown, showing?: string | null) => sendBody({ remove: films }, showing);
/** A call as a request carries it. */
const call = (tmdbId: number, mine = 4, more: object = {}) => ({ tmdbId, mine, madeAt: MADE, ...more });

/** Sends a request as one person. Who is asking is read first, so several can be started at once. */
function as<T>(person: string, request: () => T): T {
  test.signedInAs = person;
  return request();
}

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;

/** Every entry one person has, every column, as text. Two of these are equal only when nothing at all changed. */
async function everyRowOf(person: string): Promise<string> {
  const [found] = await sql<{ rows: string }>(
    "select coalesce(jsonb_agg(to_jsonb(record_entries) order by film_id)::text, 'no rows') as rows from record_entries where user_id = $1",
    [person],
  );
  return found.rows;
}

/** A person's record as the route gives it. */
async function recordOf(person: string) {
  const answer = recordAnswerSchema.parse(await (await as(person, () => read())).json());
  return answer.keptIn === "account" ? answer.entries : [];
}

beforeAll(async () => {
  database = await testDatabase();
  await addAccount(database, TESS);
  await addAccount(database, MARA);
  await addFilm(database, STALKER, { title: "Stalker", year: 1979, posterPath: "/stalker.jpg", accent: "#a1b2c3", directors: ["Andrei Tarkovsky"] });
  await addFilm(database, SOLARIS, { title: "Solaris" });
  await addFilm(database, MIRROR, { title: "Mirror" });
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: TESS });
  // Deleting a profile takes the person's record with it.
  await sql("delete from profiles");
  await sql("delete from films where tmdb_id not in ($1, $2, $3)", [STALKER, SOLARIS, MIRROR]);
  // Every test starts with nothing counted toward a rate limit, and with the counts being kept.
  await sql("delete from rate_limits");
  countAgain();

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

describe("every route", () => {
  it("refuses a person who is not signed in, and writes nothing", async () => {
    await keep([call(STALKER)]);
    const before = await everyRowOf(TESS);

    test.signedInAs = null;
    for (const response of await Promise.all([read(), keep([call(SOLARIS)], TESS), remove([STALKER], TESS)])) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Sign in first." });
    }
    expect(await everyRowOf(TESS)).toBe(before);
  });

  it("gives an honest error when the database does not answer, without the reason", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    test.database = null;
    for (const response of await Promise.all([read(), keep([call(STALKER)])])) {
      expect(response.status).toBe(503);
      const text = await response.text();
      expect(JSON.parse(text)).toEqual({ error: "The site didn’t answer. Nothing was changed. Try again." });
      expect(text).not.toMatch(/ECONNREFUSED|10\.0\.0\.7/);
    }
  });

  it("says the browser keeps the record where there is no database, and never says a write was saved", async () => {
    test.configured = false;
    expect(await (await read()).json()).toEqual({ keptIn: "browser" });
    const write = await keep([call(STALKER)]);
    expect(write.status).toBe(503);
    expect(await write.json()).toEqual({ error: "Calls can’t be saved on this copy yet." });
    expect(await sql("select 1 from record_entries")).toEqual([]);
  });
});

describe("the guard against a changed account", () => {
  it("refuses a write that says it is showing another person's record, and writes nothing", async () => {
    await keep([call(STALKER)]);
    await as(MARA, () => keep([call(SOLARIS)]));
    const [tess, mara] = [await everyRowOf(TESS), await everyRowOf(MARA)];

    // Tess is signed in, and the page still shows Mara's record: Mara was signed in when it was read.
    for (const response of [await as(TESS, () => keep([call(MIRROR)], MARA)), await as(TESS, () => remove([STALKER], MARA))]) {
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual(SOMEONE_ELSE);
    }
    expect(await everyRowOf(TESS)).toBe(tess);
    expect(await everyRowOf(MARA)).toBe(mara);
  });

  it("refuses a write that does not say whose record it is showing, and writes nothing", async () => {
    const response = await keep([call(STALKER)], null);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(CHECK);
    expect(await sql("select 1 from record_entries")).toEqual([]);
  });

  it("is never who the write is for: with the right header the call is still kept as the person signed in", async () => {
    expect((await keep([call(STALKER)], TESS)).status).toBe(200);
    expect(await sql("select user_id from record_entries")).toEqual([{ user_id: TESS }]);
  });
});

describe("a call is private to the person who made it", () => {
  it("writes as the person who is signed in, whoever the body or the address names, or refuses the body", async () => {
    await as(MARA, () => keep([call(STALKER, 4.5)]));
    const before = await everyRowOf(MARA);

    for (const named of [{ userId: MARA }, { user_id: MARA }, { person: MARA }, { username: "mara" }]) {
      for (const body of [{ keep: [call(STALKER, 1)], ...named }, { keep: [{ ...call(STALKER, 1), ...named }] }, { remove: [STALKER], ...named }]) {
        const response = await as(TESS, () => sendBody(body));
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual(CHECK);
      }
    }
    expect(await everyRowOf(TESS)).toBe("no rows");

    // An address that names Mara is not read at all: the write is Tess's, and Tess has no entry on that film to take off.
    const response = await as(TESS, () => sendBody({ remove: [STALKER] }, TESS, `${BATCH}?person=${MARA}&user_id=${MARA}`));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ entries: [], removed: [], notSaved: [{ tmdbId: STALKER, reason: "not-found" }] });
    expect(await everyRowOf(MARA)).toBe(before);
  });

  it("leaves Mara's record byte for byte whatever Tess calls, changes, settles or takes back on the same films", async () => {
    await as(MARA, () => keep([call(STALKER, 4.5), call(SOLARIS, 2, { settled: { gave: 3, at: RATED } })]));
    const before = await everyRowOf(MARA);

    await as(TESS, () => keep([call(STALKER, 1), call(SOLARIS, 5)]));
    await as(TESS, () => keep([call(STALKER, 2, { settled: { gave: 0.5, at: RATED } })]));
    await as(TESS, () => remove([STALKER, SOLARIS, MIRROR]));
    expect(await everyRowOf(MARA)).toBe(before);
    expect((await recordOf(MARA)).map((entry) => [entry.film.tmdbId, entry.mine])).toEqual(expect.arrayContaining([[STALKER, 4.5], [SOLARIS, 2]]));
  });

  it("reads only the record of the person signed in, whatever the address says, and names no other account", async () => {
    await as(MARA, () => keep([call(STALKER, 4.5)]));
    await as(TESS, () => keep([call(SOLARIS, 2)]));
    for (const address of [RECORD, `${RECORD}?person=${MARA}`, `${RECORD}?user_id=${MARA}&username=mara`]) {
      const text = await (await as(TESS, () => read(address))).text();
      expect(text).not.toContain(MARA);
      expect(text).not.toContain("Stalker");
      expect(text).not.toContain("4.5");
      expect(JSON.parse(text)).toMatchObject({ keptIn: "account", person: TESS, entries: [{ film: { tmdbId: SOLARIS }, mine: 2 }] });
    }
  });

  it("answers a write with nothing of another person's entry on the same film", async () => {
    await as(MARA, () => keep([call(STALKER, 4.5, { site: GUESS })]));
    const text = await (await as(TESS, () => keep([call(STALKER, 1)]))).text();
    expect(text).not.toContain("4.5");
    expect(text).not.toContain("4.3");
    expect(recordBatchAnswerSchema.parse(JSON.parse(text)).entries).toHaveLength(1);
  });
});

describe("GET /me/record", () => {
  it("gives a person with no record none, and makes no row for them", async () => {
    expect(await (await read()).json()).toEqual({ keptIn: "account", person: TESS, entries: [] });
    expect(await sql("select 1 from profiles")).toEqual([]);
  });

  it("gives every entry as the screens draw it, the newest made first", async () => {
    await keep([call(STALKER, 4.5, { site: GUESS }), { tmdbId: SOLARIS, mine: 3, madeAt: "2026-04-01T10:00:00.000Z" }]);
    const entries = await recordOf(TESS);
    expect(entries).toEqual([
      { film: { filmId: "tmdb-593", tmdbId: SOLARIS, title: "Solaris" }, mine: 3, madeAt: "2026-04-01T10:00:00.000Z" },
      {
        film: { filmId: "tmdb-1398", tmdbId: STALKER, title: "Stalker", year: 1979, director: "Andrei Tarkovsky", poster: "https://image.tmdb.org/t/p/w500/stalker.jpg", accent: "#a1b2c3" },
        site: GUESS,
        mine: 4.5,
        madeAt: MADE,
      },
    ]);
    for (const entry of entries) expect(entrySchema.parse(entry)).toEqual(entry);
  });
});

describe("POST /me/record/batch", () => {
  it("keeps a new call and answers with it as the database holds it", async () => {
    const response = await keep([call(STALKER, 4.5)]);
    expect(response.status).toBe(200);
    const answer = recordBatchAnswerSchema.parse(await response.json());
    expect(answer).toEqual({
      entries: [{ film: expect.objectContaining({ tmdbId: STALKER, title: "Stalker" }), mine: 4.5, madeAt: MADE }],
      removed: [],
      notSaved: [],
    });
  });

  it("gives a call with no moment the server's own, and never keeps a moment later than its clock", async () => {
    await keep([{ tmdbId: STALKER, mine: 4 }, call(SOLARIS, 4, { madeAt: "2999-01-01T00:00:00.000Z", settled: { gave: 4, at: "2999-01-02T00:00:00.000Z" } })]);
    expect(await sql("select made_at > now() or coalesce(settled_at > now(), false) as late, made_at > now() - interval '1 minute' as fresh from record_entries")).toEqual([
      { late: false, fresh: true },
      { late: false, fresh: true },
    ]);
  });

  it("changes a call until a rating answers it, and never the moment it was made or the site's guess", async () => {
    await keep([call(STALKER, 4.5, { site: GUESS })]);
    const answer = recordBatchAnswerSchema.parse(
      await (await keep([{ tmdbId: STALKER, mine: 3, madeAt: "2026-05-05T10:00:00.000Z", site: { value: 1.1, usual: 1.2, from: "tmdb" } }])).json(),
    );
    expect(answer.entries).toEqual([{ film: expect.objectContaining({ tmdbId: STALKER }), site: GUESS, mine: 3, madeAt: MADE }]);
  });

  it("settles a call once, and a settled entry never changes again", async () => {
    await keep([call(STALKER, 4.5)]);
    const settled = recordBatchAnswerSchema.parse(await (await keep([call(STALKER, 4.5, { settled: { gave: 4, at: RATED } })])).json());
    expect(settled.entries).toEqual([{ film: expect.objectContaining({ tmdbId: STALKER }), mine: 4.5, madeAt: MADE, settled: { gave: 4, at: RATED } }]);
    const before = await everyRowOf(TESS);

    // Another call, another rating, and a call with no rating at all: none of them is taken.
    for (const again of [call(STALKER, 1), call(STALKER, 1, { settled: { gave: 0.5, at: "2026-06-01T10:00:00.000Z" } }), call(STALKER, 4.5, { site: GUESS })]) {
      const answer = recordBatchAnswerSchema.parse(await (await keep([again])).json());
      expect(answer.entries).toEqual(settled.entries);
    }
    expect(await everyRowOf(TESS)).toBe(before);
  });

  it("keeps the site's guess beside a rating with no call, and a call the site had no guess on", async () => {
    const answer = recordBatchAnswerSchema.parse(
      await (await keep([{ tmdbId: STALKER, site: GUESS, madeAt: RATED, settled: { gave: 4, at: RATED } }, call(SOLARIS, 2)])).json(),
    );
    expect(answer.entries).toEqual(
      expect.arrayContaining([
        { film: expect.objectContaining({ tmdbId: STALKER }), site: GUESS, madeAt: RATED, settled: { gave: 4, at: RATED } },
        { film: expect.objectContaining({ tmdbId: SOLARIS }), mine: 2, madeAt: MADE },
      ]),
    );
    for (const entry of answer.entries) expect(entrySchema.parse(entry)).toEqual(entry);
  });

  it("takes a call back, and says so of a film that had none", async () => {
    await keep([call(STALKER), call(SOLARIS)]);
    const answer = recordBatchAnswerSchema.parse(await (await remove([STALKER, MIRROR, NO_SUCH_FILM])).json());
    expect(answer).toEqual({ entries: [], removed: [STALKER], notSaved: [{ tmdbId: MIRROR, reason: "not-found" }, { tmdbId: NO_SUCH_FILM, reason: "not-found" }] });
    expect((await recordOf(TESS)).map((entry) => entry.film.tmdbId)).toEqual([SOLARIS]);
    // A film to take off is never asked of TMDB.
    expect(tmdb.asked).toEqual([]);
  });

  it("answers with the rows the database saved, not with what was sent", async () => {
    await database.$client.exec(`
      create function always_two() returns trigger language plpgsql as $$
      begin new.mine := 2; return new; end $$;
      create trigger always_two before insert on record_entries for each row execute function always_two();`);
    try {
      const answer = recordBatchAnswerSchema.parse(await (await keep([call(STALKER, 5)])).json());
      expect(answer.entries.map((entry) => entry.mine)).toEqual([2]);
    } finally {
      await database.$client.exec("drop trigger always_two on record_entries; drop function always_two();");
    }
  });

  it("saves a film we do not have from TMDB first, and leaves out and names the ones it cannot load", async () => {
    const answer = recordBatchAnswerSchema.parse(await (await keep([call(NO_SUCH_FILM), call(NEW_FILM), call(FILM_TMDB_FAILS_FOR), call(STALKER)])).json());
    expect(answer.entries.map((entry) => entry.film.tmdbId).sort()).toEqual([STALKER, NEW_FILM].sort());
    expect(answer.notSaved).toEqual([
      { tmdbId: NO_SUCH_FILM, reason: "film-not-found" },
      { tmdbId: FILM_TMDB_FAILS_FOR, reason: "film-unavailable" },
    ]);
  });

  it("writes nothing of the person's, not even a profile row, when no entry could be kept", async () => {
    const answer = recordBatchAnswerSchema.parse(await (await keep([call(NO_SUCH_FILM)])).json());
    expect(answer).toEqual({ entries: [], removed: [], notSaved: [{ tmdbId: NO_SUCH_FILM, reason: "film-not-found" }] });
    expect(await sql("select 1 from profiles")).toEqual([]);
  });

  it(`holds ${RECORD_MAX} entries: one more is left out as "full", one taken off in the same request makes room, and one that is there can still change`, async () => {
    await keep([call(STALKER, 4)]);
    await sql("insert into films (tmdb_id, title) select 100000 + n, 'Filler ' || n from generate_series(1, $1::int) n", [RECORD_MAX - 1]);
    await sql("insert into record_entries (user_id, film_id, mine) select $1, id, 3 from films where tmdb_id > 100000", [TESS]);

    const over = recordBatchAnswerSchema.parse(await (await keep([call(SOLARIS, 2), call(STALKER, 1)])).json());
    expect(over.notSaved).toEqual([{ tmdbId: SOLARIS, reason: "full" }]);
    expect(over.entries.map((entry) => [entry.film.tmdbId, entry.mine])).toEqual([[STALKER, 1]]);
    expect(await sql("select count(*)::int as held from record_entries")).toEqual([{ held: RECORD_MAX }]);

    const swapped = recordBatchAnswerSchema.parse(await (await sendBody({ keep: [call(SOLARIS, 2)], remove: [STALKER] })).json());
    expect(swapped).toMatchObject({ removed: [STALKER], notSaved: [], entries: [{ film: { tmdbId: SOLARIS } }] });
    expect(await sql("select count(*)::int as held from record_entries")).toEqual([{ held: RECORD_MAX }]);
  });

  it(`takes ${RECORD_BATCH_MAX} entries in one request, and refuses one more before anything is written`, async () => {
    const films = Array.from({ length: RECORD_BATCH_MAX + 1 }, (_, i) => 100001 + i);
    await sql("insert into films (tmdb_id, title) select 100000 + n, 'Filler ' || n from generate_series(1, $1::int) n", [RECORD_BATCH_MAX + 1]);

    const over = await keep(films.map((tmdbId) => call(tmdbId)));
    expect(over.status).toBe(400);
    expect(await over.json()).toEqual(CHECK);
    expect((await sendBody({ keep: films.slice(1).map((tmdbId) => call(tmdbId)), remove: [films[0]] })).status).toBe(400);
    expect(await sql("select 1 from record_entries")).toEqual([]);

    const most = await keep(films.slice(1).map((tmdbId) => call(tmdbId)));
    expect(most.status).toBe(200);
    expect(recordBatchAnswerSchema.parse(await most.json()).entries).toHaveLength(RECORD_BATCH_MAX);
  });

  it("is refused by the database too: a rating that is not half stars, half a guess, half a rating, and an entry that says nothing", async () => {
    const add = (columns: string, values: string) =>
      sql(`insert into record_entries (user_id, film_id, ${columns}) select $1, id, ${values} from films where tmdb_id = $2`, [TESS, STALKER]);
    await sql("insert into profiles (id) values ($1)", [TESS]);
    await expect(add("mine", "4.3")).rejects.toThrow(/record_entries_mine_half_steps/);
    await expect(add("mine, settled_rating, settled_at", "4, 5.5, now()")).rejects.toThrow(/record_entries_settled_rating_half_steps/);
    await expect(add("mine, settled_rating", "4, 3")).rejects.toThrow(/record_entries_settled_whole/);
    await expect(add("mine, site_guess", "4, 4.3")).rejects.toThrow(/record_entries_site_whole/);
    await expect(add("mine, site_guess, site_usual, site_usual_from", "4, 4.3, 4.1, 'critics'")).rejects.toThrow(/record_entries_site_usual_from_known/);
    await expect(add("mine, site_guess, site_usual, site_usual_from", "4, 5.3, 4.1, 'tmdb'")).rejects.toThrow(/record_entries_site_in_stars/);
    await expect(add("site_guess, site_usual, site_usual_from", "4.3, 4.1, 'tmdb'")).rejects.toThrow(/record_entries_says_something/);
    await expect(add("settled_rating, settled_at", "4, now()")).rejects.toThrow(/record_entries_says_something/);
  });

  it("refuses a film named twice, a rating that is not one, an entry that says nothing, and anything that is not a batch", async () => {
    await keep([call(STALKER)]);
    const before = await everyRowOf(TESS);
    const refused: unknown[] = [
      { keep: [call(SOLARIS), call(SOLARIS, 2)] },
      { keep: [call(SOLARIS)], remove: [SOLARIS] },
      { remove: [SOLARIS, SOLARIS] },
      { keep: [call(SOLARIS, 4.3)] },
      { keep: [call(SOLARIS, 0)] },
      { keep: [call(SOLARIS, 5.5)] },
      { keep: [{ tmdbId: SOLARIS, madeAt: MADE }] },
      { keep: [{ tmdbId: SOLARIS, site: GUESS }] },
      { keep: [{ tmdbId: SOLARIS, settled: { gave: 4, at: RATED } }] },
      { keep: [call(SOLARIS, 4, { settled: { gave: 4 } })] },
      { keep: [call(SOLARIS, 4, { settled: { gave: 4.2, at: RATED } })] },
      { keep: [call(SOLARIS, 4, { site: { value: 9, usual: 4, from: "everyone" } })] },
      { keep: [call(SOLARIS, 4, { site: { value: 4, usual: 4, from: "critics" } })] },
      { keep: [call(SOLARIS, 4, { madeAt: "yesterday" })] },
      { keep: [call(SOLARIS, 4, { film: { title: "Solaris" } })] },
      { keep: [{ ...call(SOLARIS), tmdbId: "593" }] },
      { keep: [null] },
      { keep: "calls" },
      { remove: ["593"] },
      { keep: [], position: 0 },
    ];
    for (const body of refused) {
      const response = await sendBody(body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(await response.json()).toEqual(CHECK);
    }
    for (const body of ["not json", null, []]) expect((await sendBody(body)).status, JSON.stringify(body)).toBe(400);
    expect(await everyRowOf(TESS)).toBe(before);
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

  it("stops keeping calls at the limit, writes nothing, and leaves another person alone", async () => {
    await keep([call(STALKER)]);
    await as(MARA, () => keep([call(SOLARIS)]));
    const before = [await everyRowOf(TESS), await everyRowOf(MARA)];
    await fillLimit(database, "record-write", TESS);

    await expectTooMany(await as(TESS, () => keep([call(MIRROR)])), RATE_LIMITS["record-write"].seconds);
    await expectTooMany(await as(TESS, () => remove([STALKER])), RATE_LIMITS["record-write"].seconds);
    expect([await everyRowOf(TESS), await everyRowOf(MARA)]).toEqual(before);

    expect((await as(MARA, () => keep([call(MIRROR)]))).status).toBe(200);
    // Reading has a limit of its own.
    expect((await as(TESS, () => read())).status).toBe(200);
  });

  it("asks before the body is read: a request over the limit is a 429 whatever it carries", async () => {
    await fillLimit(database, "record-write", TESS);
    await expectTooMany(await sendBody("not json", MARA), RATE_LIMITS["record-write"].seconds);
  });

  it("counts the films it would fetch from TMDB, and asks for none of them when that is over", async () => {
    await keep([call(STALKER)]);
    const before = await everyRowOf(TESS);
    await fillLimit(database, "films-fetch", TESS, 1);

    await expectTooMany(await keep([call(9001), call(9002), call(STALKER, 1)]), RATE_LIMITS["films-fetch"].seconds);
    expect(tmdb.asked).toEqual([]);
    expect(await everyRowOf(TESS)).toBe(before);
    // Films we already have cost nothing.
    expect((await keep([call(SOLARIS), call(MIRROR)])).status).toBe(200);
  });

  it("stops reading at its limit", async () => {
    await fillLimit(database, "me-read", TESS);
    await expectTooMany(await read(), RATE_LIMITS["me-read"].seconds);
    expect((await as(MARA, () => read())).status).toBe(200);
  });

  it("limits nothing on a copy of the site with no database", async () => {
    for (const name of ["record-write", "films-fetch", "me-read"] as const) await fillLimit(database, name, TESS);
    test.configured = false;
    expect(await (await read()).json()).toEqual({ keptIn: "browser" });
    expect((await keep([call(STALKER)])).status).toBe(503);
  });
});
