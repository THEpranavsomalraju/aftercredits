import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NO_ANSWER } from "@/lib/api/ask";
import { SIGNED_IN_AS_HEADER, SIGNED_IN_AS_SOMEONE_ELSE } from "@/lib/api/signed-in-as";
import { RECORD_BATCH_MAX } from "@/lib/config";
import { CANNOT_KEEP_CALL, recordAccount, recordChanges } from "./account";
import type { Entry } from "./model";

// The browser's side of the record routes, with a made-up server. Every film is made up.

const TESS = "11111111-1111-4111-8111-111111111111";
const ROUTE = "/api/v1/me/record";
const MADE = "2026-12-01T10:00:00.000Z";
const RATED = "2026-12-09T21:30:00.000Z";
const GUESS = { value: 4.3, usual: 4.1, from: "everyone" as const };

/** A call as the browser shows it before the server has answered. */
const call = (n: number, mine = 4, extra: Partial<Entry> = {}): Entry => ({ film: { filmId: `tmdb-${n}`, tmdbId: n, title: `Film ${n}` }, mine, madeAt: MADE, ...extra });
/** The same call as the server saved it: its film has the year, which only the film's row knows. */
const saved = (n: number, mine = 4, extra: Partial<Entry> = {}): Entry => ({ ...call(n, mine, extra), film: { filmId: `tmdb-${n}`, tmdbId: n, title: `Film ${n}`, year: 1979 } });

const server = vi.fn<(route: string, init: RequestInit) => Promise<Response>>();
/** What was sent, as a test reads it. */
const sent = () => server.mock.calls.map(([route, init]) => ({ method: init.method, route, body: init.body === undefined ? undefined : JSON.parse(init.body as string) }));
const answer = (entries: Entry[], removed: number[] = [], notSaved: { tmdbId: number; reason: string }[] = []) => Response.json({ entries, removed, notSaved });

beforeEach(() => {
  server.mockReset();
  vi.stubGlobal("fetch", server);
});
afterEach(() => vi.unstubAllGlobals());

describe("recordChanges", () => {
  it("finds a new call, a changed call, a settled call and one taken back, and nothing else", () => {
    const before = [saved(1), saved(2), saved(3), saved(4)];
    const after = [call(5), saved(1), saved(2, 3), saved(3, 4, { settled: { gave: 4, at: RATED } })];
    expect(recordChanges(before, after)).toEqual({ kept: [after[0], after[2], after[3]], removed: [before[3]] });
    expect(recordChanges(before, before)).toEqual({ kept: [], removed: [] });
  });

  it("knows a film by its TMDB id whatever page the call was made from", () => {
    expect(recordChanges([saved(1)], [{ ...call(1), film: { filmId: "orbit", tmdbId: 1, title: "Orbit" } }])).toEqual({ kept: [], removed: [] });
  });
});

describe("load", () => {
  it("gives what the account holds and who the server took the person to be", async () => {
    server.mockResolvedValueOnce(Response.json({ keptIn: "account", person: TESS, entries: [saved(1)] }));
    expect(await recordAccount.load()).toEqual({ keptIn: "account", person: TESS, value: [saved(1)] });
    expect(sent()).toEqual([{ method: "GET", route: ROUTE, body: undefined }]);
  });

  it("says the browser keeps it on a copy with no database", async () => {
    server.mockResolvedValueOnce(Response.json({ keptIn: "browser" }));
    expect(await recordAccount.load()).toEqual({ keptIn: "browser" });
  });

  it("is failed for no answer, a refusal, and an answer of another shape", async () => {
    server.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await recordAccount.load()).toBe("failed");
    server.mockResolvedValueOnce(Response.json({ error: "The site didn’t answer. Nothing was changed. Try again." }, { status: 503 }));
    expect(await recordAccount.load()).toBe("failed");
    server.mockResolvedValueOnce(Response.json({ keptIn: "account", person: TESS, entries: [{ madeAt: MADE }] }));
    expect(await recordAccount.load()).toBe("failed");
  });
});

describe("send", () => {
  it("sends a new call with the site's guess, as the person it was read for, and puts the saved entry in its place", async () => {
    server.mockResolvedValueOnce(answer([saved(2, 4.5, { site: GUESS })]));
    const after = [call(2, 4.5, { site: GUESS }), saved(1)];
    expect(await recordAccount.send(TESS, [saved(1)], after)).toEqual({ ok: true, value: [saved(2, 4.5, { site: GUESS }), saved(1)] });
    expect(sent()).toEqual([{ method: "POST", route: `${ROUTE}/batch`, body: { keep: [{ tmdbId: 2, mine: 4.5, site: GUESS, madeAt: MADE }], remove: [] } }]);
    const [, init] = server.mock.calls[0];
    expect(new Headers(init.headers).get(SIGNED_IN_AS_HEADER)).toBe(TESS);
    // Finished by the browser after the page has gone.
    expect(init.keepalive).toBe(true);
  });

  it("sends a call taken back as a film to take off, and a settled call with its rating", async () => {
    server.mockResolvedValueOnce(answer([saved(2, 4, { settled: { gave: 3.5, at: RATED } })], [1]));
    const settled = call(2, 4, { settled: { gave: 3.5, at: RATED } });
    expect(await recordAccount.send(TESS, [saved(1), saved(2)], [settled])).toEqual({ ok: true, value: [saved(2, 4, { settled: { gave: 3.5, at: RATED } })] });
    expect(sent()[0].body).toEqual({ keep: [{ tmdbId: 2, mine: 4, madeAt: MADE, settled: { gave: 3.5, at: RATED } }], remove: [1] });
  });

  it("sends nothing when nothing an account keeps changed", async () => {
    expect(await recordAccount.send(TESS, [saved(1)], [saved(1)])).toEqual({ ok: true, value: [saved(1)] });
    expect(server).not.toHaveBeenCalled();
  });

  it(`sends more than ${RECORD_BATCH_MAX} changes that many at a time, one request after another`, async () => {
    const after = Array.from({ length: RECORD_BATCH_MAX + 2 }, (_, i) => call(i + 10));
    server.mockImplementation(async (_route, init) => {
      const body = JSON.parse(init.body as string) as { keep: { tmdbId: number }[] };
      return answer(body.keep.map((entry) => saved(entry.tmdbId)));
    });
    const outcome = await recordAccount.send(TESS, [saved(1)], after);
    expect(outcome).toEqual({ ok: true, value: after.map((entry) => saved(entry.film.tmdbId ?? 0)) });
    // The entry to take off goes first, with the first of the calls.
    expect(sent().map(({ body }) => [body.remove.length, body.keep.length])).toEqual([[1, RECORD_BATCH_MAX - 1], [0, 3]]);
  });

  it("sends nothing when a new call is on a film with no TMDB id, and takes nothing off for one", async () => {
    const madeUp: Entry = { film: { filmId: "orbit", title: "Orbit" }, mine: 4, madeAt: MADE };
    expect(await recordAccount.send(TESS, [], [madeUp])).toEqual({ ok: false, reason: CANNOT_KEEP_CALL });
    expect(await recordAccount.send(TESS, [madeUp], [])).toEqual({ ok: true, value: [] });
    expect(server).not.toHaveBeenCalled();
  });

  it("says why an entry was left out, so the record is read again, and that a film to take off was not there is fine", async () => {
    server.mockResolvedValueOnce(answer([], [], [{ tmdbId: 2, reason: "full" }]));
    expect(await recordAccount.send(TESS, [], [call(2)])).toEqual({ ok: false, reason: "You have as many open calls as an account holds. Log one of those films first." });
    server.mockResolvedValueOnce(answer([], [], [{ tmdbId: 2, reason: "film-unavailable" }]));
    expect(await recordAccount.send(TESS, [], [call(2)])).toEqual({ ok: false, reason: "That film didn’t load, so the call wasn’t kept. Try again." });
    server.mockResolvedValueOnce(answer([], [], [{ tmdbId: 1, reason: "not-found" }]));
    expect(await recordAccount.send(TESS, [saved(1)], [])).toEqual({ ok: true, value: [] });
  });

  it("gives the server's own line for a refusal, the plain one for no answer, and says when another person is signed in", async () => {
    server.mockResolvedValueOnce(Response.json({ error: "That’s too many in a short time. Try again in 30 seconds." }, { status: 429 }));
    expect(await recordAccount.send(TESS, [], [call(1)])).toEqual({ ok: false, reason: "That’s too many in a short time. Try again in 30 seconds." });
    server.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await recordAccount.send(TESS, [], [call(1)])).toEqual({ ok: false, reason: NO_ANSWER });
    server.mockResolvedValueOnce(Response.json({ error: SIGNED_IN_AS_SOMEONE_ELSE }, { status: 409 }));
    expect(await recordAccount.send(TESS, [], [call(1)])).toEqual({ ok: false, reason: SIGNED_IN_AS_SOMEONE_ELSE, someoneElse: true });
  });
});
