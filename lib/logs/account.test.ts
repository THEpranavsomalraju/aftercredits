import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOG_BATCH_MAX, LOG_BATCH_MAX_CHARS, LOG_SAVE_RETRY_WAIT_MS, LOG_SAVE_TRIES } from "@/lib/config";
import { accountKeeper, NO_ANSWER, toBatches } from "./account";
import type { LogChanges } from "./changes";
import type { MyLog } from "./mine";
import { logBatchSchema, newLogSchema, SIGNED_IN_AS_HEADER } from "./wire";

// Every person, film and log here is made up. The server is a made-up `fetch`.
const TESS = "7f0c3a52-1111-4222-8333-444455556666";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const log = (n: number, more: Partial<MyLog> = {}): MyLog => ({
  id: id(n),
  film: { filmId: "tmdb-27205", tmdbId: 27205, title: "A Quiet Orbit", year: 2019 },
  watchedOn: "2026-03-01",
  rating: 4,
  text: "",
  loggedAt: "2026-12-22T10:00:00.000Z",
  ...more,
});

const newLog = newLogSchema.parse({ id: id(1), tmdbId: 27205, watchedOn: "2026-03-01", rating: 4, text: "" });

const server = vi.fn<(route: string, init: RequestInit) => Promise<Response>>();
const waits: number[] = [];
const keeper = accountKeeper(async (ms) => void waits.push(ms));

const changes = (more: Partial<LogChanges>): LogChanges => ({ added: [], changed: [], removed: [], ...more });
const sentBody = (call: number) => JSON.parse(server.mock.calls[call][1].body as string);
const sentAs = (call: number) => (server.mock.calls[call][1].headers as Record<string, string>)[SIGNED_IN_AS_HEADER];

beforeEach(() => {
  server.mockReset();
  waits.length = 0;
  vi.stubGlobal("fetch", server);
});

afterEach(() => vi.unstubAllGlobals());

describe("reading the account", () => {
  it("reads every page, each starting after the last id of the one before", async () => {
    server
      .mockResolvedValueOnce(Response.json({ keptIn: "account", person: TESS, logs: [log(1), log(2)], next: id(2), total: 3 }))
      .mockResolvedValueOnce(Response.json({ keptIn: "account", person: TESS, logs: [log(3)], next: null, total: 3 }));

    expect(await keeper.load()).toEqual({ keptIn: "account", person: TESS, logs: [log(1), log(2), log(3)] });
    expect(server.mock.calls.map(([route]) => route)).toEqual(["/api/v1/me/logs", `/api/v1/me/logs?after=${id(2)}`]);
  });

  it("reads a log that fits on one page, and one that is empty", async () => {
    server.mockResolvedValueOnce(Response.json({ keptIn: "account", person: TESS, logs: [log(1)], next: null, total: 1 }));
    expect(await keeper.load()).toEqual({ keptIn: "account", person: TESS, logs: [log(1)] });
    server.mockResolvedValueOnce(Response.json({ keptIn: "account", person: TESS, logs: [], next: null, total: 0 }));
    expect(await keeper.load()).toEqual({ keptIn: "account", person: TESS, logs: [] });
  });

  it("fails when the server gives the same page again, and does not ask for ever", async () => {
    server.mockImplementation(async () => Response.json({ keptIn: "account", person: TESS, logs: [log(1)], next: id(1), total: 2 }));
    expect(await keeper.load()).toBe("failed");
    expect(server).toHaveBeenCalledTimes(2);
  });

  it("says the browser keeps the log on a copy of the site with no database", async () => {
    server.mockResolvedValueOnce(Response.json({ keptIn: "browser" }));
    expect(await keeper.load()).toEqual({ keptIn: "browser" });
  });

  it("fails, and never gives an empty log, when the server refuses, is not reached, or makes no sense", async () => {
    server.mockResolvedValueOnce(Response.json({ error: "Sign in first." }, { status: 401 }));
    expect(await keeper.load()).toBe("failed");

    server.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await keeper.load()).toBe("failed");

    server.mockResolvedValueOnce(new Response("<html>502</html>", { status: 200 }));
    expect(await keeper.load()).toBe("failed");

    server.mockResolvedValueOnce(Response.json({ keptIn: "account", logs: "none" }));
    expect(await keeper.load()).toBe("failed");
  });

  it("fails when a later page cannot be read, and does not show the pages before it as the whole log", async () => {
    server
      .mockResolvedValueOnce(Response.json({ keptIn: "account", person: TESS, logs: [log(1)], next: id(1), total: 2 }))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await keeper.load()).toBe("failed");
  });

  it("fails when another person signs in between two pages", async () => {
    server
      .mockResolvedValueOnce(Response.json({ keptIn: "account", person: TESS, logs: [log(1)], next: id(1), total: 2 }))
      .mockResolvedValueOnce(Response.json({ keptIn: "account", person: "someone-else", logs: [log(2)], next: null, total: 1 }));
    expect(await keeper.load()).toBe("failed");
  });
});

describe("adding one log", () => {
  it("sends it as the person the server named, and gives back the row the server saved", async () => {
    const saved = log(1, { text: "As saved." });
    server.mockResolvedValueOnce(Response.json({ log: saved }, { status: 201 }));

    expect(await keeper.add(TESS, newLog)).toEqual({ ok: true, log: saved });
    expect(server).toHaveBeenCalledWith("/api/v1/me/logs", expect.objectContaining({ method: "POST" }));
    expect(sentAs(0)).toBe(TESS);
    expect(sentBody(0)).toEqual(JSON.parse(JSON.stringify(newLog)));
    expect(waits).toEqual([]);
  });

  it("gives the server's own line when it refuses, and does not send again", async () => {
    server.mockResolvedValueOnce(Response.json({ error: "That film wasn’t found. Pick it again." }, { status: 404 }));
    expect(await keeper.add(TESS, newLog)).toEqual({ ok: false, reason: "That film wasn’t found. Pick it again." });
    expect(server).toHaveBeenCalledTimes(1);
  });

  it("sends the same log again when no answer comes, and takes the answer that does", async () => {
    server
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(new Response("<html>504</html>", { status: 504 }))
      .mockResolvedValueOnce(Response.json({ log: log(1) }));

    expect(await keeper.add(TESS, newLog)).toEqual({ ok: true, log: log(1) });
    expect(server).toHaveBeenCalledTimes(3);
    // The very same id each time, which is what makes sending it again safe.
    expect([sentBody(0).id, sentBody(1).id, sentBody(2).id]).toEqual([id(1), id(1), id(1)]);
    expect(waits).toEqual([LOG_SAVE_RETRY_WAIT_MS, LOG_SAVE_RETRY_WAIT_MS]);
  });

  it("stops after LOG_SAVE_TRIES with no answer, and does not claim the log is or is not saved", async () => {
    server.mockRejectedValue(new TypeError("Failed to fetch"));
    expect(await keeper.add(TESS, newLog)).toEqual({ ok: false, reason: NO_ANSWER });
    expect(server).toHaveBeenCalledTimes(LOG_SAVE_TRIES);
  });
});

describe("sending changes", () => {
  it("sends what was added, changed and removed in one request, and gives back the rows as saved", async () => {
    const added = log(1, { text: "New.", importId: id(900), tags: ["rewatch-club"], onlyMe: true });
    const from = log(2, { rating: 3, where: "Prism Cinema", unpublished: true });
    const to = { ...from, rating: 4.5, where: undefined, unpublished: undefined };
    server.mockResolvedValueOnce(Response.json({ saved: [added, to], removed: [id(3)], notSaved: [] }));

    expect(await keeper.save(TESS, changes({ added: [added], changed: [{ from, to }], removed: [id(3)] }))).toEqual({ saved: [added, to], complete: true });
    expect(server).toHaveBeenCalledWith("/api/v1/me/logs/batch", expect.objectContaining({ method: "POST" }));
    expect(sentAs(0)).toBe(TESS);
    const body = sentBody(0);
    // Only the parts that differ are sent, and a part the log no longer has is sent as null.
    expect(body.change).toEqual([{ id: id(2), rating: 4.5, where: null, unpublished: false }]);
    expect(body.add[0]).toMatchObject({ id: id(1), tmdbId: 27205, text: "New.", importId: id(900), tags: ["rewatch-club"], onlyMe: true, loggedAt: added.loggedAt });
    expect(body.remove).toEqual([id(3)]);
    // The server's own rules take what is sent.
    expect(logBatchSchema.safeParse(body).success).toBe(true);
  });

  it("sends nothing for a log whose film details alone are different", async () => {
    const from = log(1);
    const to = { ...from, film: { ...from.film, director: "Ines Varga" } };
    expect(await keeper.save(TESS, changes({ changed: [{ from, to }] }))).toEqual({ saved: [], complete: true });
    expect(server).not.toHaveBeenCalled();
  });

  it("splits many logs into requests of at most LOG_BATCH_MAX, one after another", async () => {
    const added = Array.from({ length: LOG_BATCH_MAX * 2 + 1 }, (_, n) => log(n + 1));
    server.mockImplementation(async (_route, init) => Response.json({ saved: JSON.parse(init.body as string).add.map((one: { id: string }) => log(Number(one.id.slice(-12)))), removed: [], notSaved: [] }));

    const outcome = await keeper.save(TESS, changes({ added }));
    expect(outcome.complete).toBe(true);
    expect(outcome.saved).toHaveLength(added.length);
    expect(server.mock.calls.map((_, call) => sentBody(call).add.length)).toEqual([LOG_BATCH_MAX, LOG_BATCH_MAX, 1]);
  });

  it("starts a new request before the words pass LOG_BATCH_MAX_CHARS", () => {
    const long = "x".repeat(LOG_BATCH_MAX_CHARS / 2 - 1);
    const { batches, complete } = toBatches(changes({ added: [log(1, { text: long }), log(2, { text: long }), log(3, { text: long })] }));
    expect(complete).toBe(true);
    expect(batches.map((batch) => batch.add.length)).toEqual([2, 1]);
  });

  it("is not complete when the server names a log it did not save, and still sends the rest", async () => {
    const added = Array.from({ length: LOG_BATCH_MAX + 1 }, (_, n) => log(n + 1));
    server
      .mockResolvedValueOnce(Response.json({ saved: added.slice(1, LOG_BATCH_MAX), removed: [], notSaved: [{ id: id(1), reason: "film-not-found" }] }))
      .mockResolvedValueOnce(Response.json({ saved: added.slice(LOG_BATCH_MAX), removed: [], notSaved: [] }));

    const outcome = await keeper.save(TESS, changes({ added }));
    expect(outcome.complete).toBe(false);
    expect(outcome.saved).toHaveLength(LOG_BATCH_MAX);
    expect(server).toHaveBeenCalledTimes(2);
  });

  it("stops at a request that is refused or gets no answer, and keeps what was saved before it", async () => {
    const added = Array.from({ length: LOG_BATCH_MAX * 2 + 1 }, (_, n) => log(n + 1));
    server
      .mockResolvedValueOnce(Response.json({ saved: added.slice(0, LOG_BATCH_MAX), removed: [], notSaved: [] }))
      .mockResolvedValueOnce(Response.json({ error: "You’re signed in as someone else in this browser now. Reload the page." }, { status: 409 }));

    const outcome = await keeper.save(TESS, changes({ added }));
    expect(outcome.complete).toBe(false);
    expect(outcome.saved).toHaveLength(LOG_BATCH_MAX);
    expect(server).toHaveBeenCalledTimes(2);
  });

  it("is not complete for a log the account cannot hold: no TMDB id, or an id of another kind", async () => {
    const noTmdb = log(1, { film: { filmId: "pears", title: "Pears", year: 2021 } });
    const oldId = log(2, { id: "kept-27205" });
    const oldImport = log(3, { importId: "old" });
    server.mockResolvedValueOnce(Response.json({ saved: [log(4)], removed: [], notSaved: [] }));

    const outcome = await keeper.save(TESS, changes({ added: [noTmdb, oldId, oldImport, log(4)], removed: ["kept-1"] }));
    expect(outcome).toEqual({ saved: [log(4)], complete: false });
    expect(sentBody(0).add.map((one: { id: string }) => one.id)).toEqual([id(4)]);
    // An id of another kind was never in the account, so nothing is asked to be removed.
    expect(sentBody(0).remove).toEqual([]);
  });
});
