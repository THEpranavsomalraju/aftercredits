import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LOG_BATCH_MAX, LOGS_MAX, RATE_LIMIT_PAUSE_SECONDS, RATE_LIMIT_SWEEP_ONE_IN, RATE_LIMITS } from "@/lib/config";
import { testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain, overLimit, refuseOverLimit, sweepEnded } from "./index";
import { endEveryStretch, from, fillLimit } from "./test-limits";

// Against a real Postgres with our real migrations in it. Every person and address is made up.

const test = vi.hoisted(() => ({ configured: true, down: false, address: "203.0.113.7" }) as {
  database: TestDatabase;
  configured: boolean;
  down: boolean;
  address: string;
});

vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  databaseConfigured: () => test.configured,
  getDatabase: () => {
    // As the driver fails: the message repeats the address, and the code is how the log knows to leave it out.
    if (test.down) throw Object.assign(new Error("connect ECONNREFUSED 10.0.0.7:5432"), { code: "ECONNREFUSED" });
    return test.database;
  },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-real-ip": test.address }) }));

const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";
const { max, seconds } = RATE_LIMITS["profile-write"];

const rows = async () => (await test.database.$client.query<{ name: string; key: string; count: number }>("select name, key, count from rate_limits")).rows;
/** Counts `times` requests one after another, and gives what each was told. */
async function ask(times: number, ...asked: Parameters<typeof overLimit>): Promise<(number | null)[]> {
  const told: (number | null)[] = [];
  for (let n = 0; n < times; n++) told.push(await overLimit(...asked));
  return told;
}

beforeAll(async () => {
  test.database = await testDatabase();
});

beforeEach(async () => {
  Object.assign(test, { configured: true, down: false, address: "203.0.113.7" });
  countAgain();
  await test.database.$client.query("delete from rate_limits");
  // No test deletes ended counts by chance. The ones about that say so.
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("counting toward a limit", () => {
  it("lets through as many as the rule says, and then says how long to wait", async () => {
    const told = await ask(max + 2, "profile-write", TESS);
    expect(told.slice(0, max)).toEqual(Array(max).fill(null));
    for (const wait of told.slice(max)) {
      expect(wait).toBeGreaterThan(0);
      expect(wait).toBeLessThanOrEqual(seconds);
    }
  });

  it("counts each person, and each limit, by itself", async () => {
    await fillLimit(test.database, "profile-write", TESS);
    expect(await overLimit("profile-write", TESS)).not.toBeNull();
    expect(await overLimit("profile-write", MARA)).toBeNull();
    expect(await overLimit("logs-write", TESS)).toBeNull();
  });

  it("starts the count again when the stretch has ended", async () => {
    await fillLimit(test.database, "profile-write", TESS);
    expect(await overLimit("profile-write", TESS)).not.toBeNull();
    await endEveryStretch(test.database);
    expect(await ask(max + 1, "profile-write", TESS)).toEqual([...Array(max).fill(null), expect.any(Number)]);
  });

  it("does not make the wait longer by asking again while over the limit", async () => {
    await fillLimit(test.database, "profile-write", TESS);
    const [first, , , later] = await ask(4, "profile-write", TESS);
    expect(later).toBeLessThanOrEqual(first!);
  });

  it("counts what a request costs, when a limit counts something other than requests", async () => {
    const films = RATE_LIMITS["films-fetch"].max;
    expect(await overLimit("films-fetch", TESS, { cost: films - LOG_BATCH_MAX })).toBeNull();
    expect(await overLimit("films-fetch", TESS, { cost: LOG_BATCH_MAX })).toBeNull();
    expect(await overLimit("films-fetch", TESS, { cost: 1 })).not.toBeNull();
  });

  it("counts nothing, and asks the database nothing, for a request that costs nothing", async () => {
    await fillLimit(test.database, "films-fetch", TESS);
    expect(await overLimit("films-fetch", TESS, { cost: 0 })).toBeNull();
    expect((await rows())[0].count).toBe(RATE_LIMITS["films-fetch"].max);
  });

  it("answers a route with a 429 that says when to try again, in the header and in words", async () => {
    expect(await refuseOverLimit("profile-write", TESS)).toBeNull();
    await fillLimit(test.database, "profile-write", TESS);
    const refused = await refuseOverLimit("profile-write", TESS);
    expect(refused!.status).toBe(429);
    const wait = Number(refused!.headers.get("Retry-After"));
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(seconds);
    expect(await refused!.json()).toEqual({ error: "That’s too many in a short time. Try again in 10 minutes." });
  });
});

describe("a visitor who is not signed in", () => {
  it("is counted by network address, and another address has its own count", async () => {
    await fillLimit(test.database, "taste-read", from("203.0.113.7"));
    expect(await overLimit("taste-read", null)).not.toBeNull();
    test.address = "198.51.100.9";
    expect(await overLimit("taste-read", null)).toBeNull();
  });

  it("shares a count with the rest of their IPv6 network", async () => {
    await fillLimit(test.database, "taste-read", from("2001:db8:12:3400::1"));
    test.address = "2001:db8:12:3400:aaaa:bbbb:cccc:dddd";
    expect(await overLimit("taste-read", null)).not.toBeNull();
  });
});

describe("what is kept", () => {
  it("is one row for each limit and each person, with no id and no address in it", async () => {
    await overLimit("profile-write", TESS);
    await overLimit("profile-write", TESS);
    await overLimit("taste-read", null);
    const kept = await rows();
    expect(kept.map((row) => [row.name, row.count]).sort()).toEqual([["profile-write", 2], ["taste-read", 1]]);
    expect(JSON.stringify(kept)).not.toContain(TESS);
    expect(JSON.stringify(kept)).not.toContain("203.0.113");
  });

  it("deletes the counts that have ended, and leaves the ones still running", async () => {
    await overLimit("profile-write", TESS);
    await overLimit("logs-write", TESS);
    await test.database.$client.query("update rate_limits set expires_at = now() - interval '1 second' where name = 'logs-write'");
    await sweepEnded();
    expect((await rows()).map((row) => row.name)).toEqual(["profile-write"]);
  });

  it("deletes them on about one request in RATE_LIMIT_SWEEP_ONE_IN, after counting that request", async () => {
    await overLimit("logs-write", MARA);
    await endEveryStretch(test.database);

    vi.mocked(Math.random).mockReturnValue(1 / RATE_LIMIT_SWEEP_ONE_IN);
    await overLimit("profile-write", TESS);
    expect(await rows()).toHaveLength(2);

    vi.mocked(Math.random).mockReturnValue(0.99 / RATE_LIMIT_SWEEP_ONE_IN);
    expect(await overLimit("profile-write", TESS)).toBeNull();
    expect((await rows()).map((row) => [row.name, row.count])).toEqual([["profile-write", 2]]);
  });
});

describe("a real import", () => {
  /** One batch request as the route counts it: the request, and the films in it that we do not have. */
  const batch = async (newFilms: number) =>
    (await overLimit("logs-batch", TESS)) ?? (await overLimit("films-fetch", TESS, { cost: newFilms }));

  it("of 5,000 logs in 100 batches is never stopped, even when we have none of its films", async () => {
    for (let sent = 0; sent < 100; sent++) expect(await batch(LOG_BATCH_MAX)).toBeNull();
  });

  it("of a full log is never stopped, and neither is undoing it and importing it again", async () => {
    const batches = Math.ceil(LOGS_MAX / LOG_BATCH_MAX);
    // The import, with every film new. The undo removes logs, and the second import finds the films already here.
    for (let sent = 0; sent < batches; sent++) expect(await batch(LOG_BATCH_MAX)).toBeNull();
    for (let sent = 0; sent < batches * 2; sent++) expect(await batch(0)).toBeNull();
    // One more of each is over.
    expect(await overLimit("logs-batch", TESS)).not.toBeNull();
    expect(await overLimit("films-fetch", TESS, { cost: 1 })).not.toBeNull();
  });
});

describe("when counts cannot be kept", () => {
  it("limits nothing on a copy of the site with no database", async () => {
    test.configured = false;
    test.down = true;
    expect(await ask(max + 5, "profile-write", TESS)).toEqual(Array(max + 5).fill(null));
    expect(console.error).not.toHaveBeenCalled();
  });

  it("lets the request through when the database fails, and says so in the server's log without the address", async () => {
    test.down = true;
    expect(await overLimit("profile-write", TESS)).toBeNull();
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).toContain('Rate limit \\"profile-write\\" could not be counted');
    expect(logged).not.toContain("10.0.0.7");
  });

  it("refuses instead, for the few requests that ask for that", async () => {
    test.down = true;
    expect(await overLimit("taste-read", null, { whenDown: "refuse" })).toBe(RATE_LIMIT_PAUSE_SECONDS);
  });

  it("stops asking the database for a while after a failure, and then counts again", async () => {
    test.down = true;
    await overLimit("profile-write", TESS);
    test.down = false;
    await fillLimit(test.database, "profile-write", TESS);

    // Still not counting: the database is not asked, so nobody waits for one that is down.
    expect(await overLimit("profile-write", TESS)).toBeNull();
    expect(await overLimit("taste-read", null, { whenDown: "refuse" })).toBe(RATE_LIMIT_PAUSE_SECONDS);
    expect(console.error).toHaveBeenCalledTimes(2);

    vi.spyOn(Date, "now").mockReturnValue(Date.now() + RATE_LIMIT_PAUSE_SECONDS * 1000 + 1);
    expect(await overLimit("profile-write", TESS)).not.toBeNull();
  });
});
