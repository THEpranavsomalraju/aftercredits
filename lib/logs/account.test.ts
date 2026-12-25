import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOG_BATCH_FILM_TRIES, LOG_BATCH_IMPORTS_MAX, LOG_BATCH_MAX, LOG_BATCH_WAIT_MAX_MS, LOG_BATCH_WAITS_MAX, LOG_BATCH_MAX_CHARS, LOG_SAVE_RETRY_WAIT_MS, LOG_SAVE_TRIES, LOG_SAVE_WAIT_MAX_MS, LOG_SAVE_WAITS_MAX, LOG_STORED_TEXT_MAX_CHARS } from "@/lib/config";
import { accountKeeper, ID_USED, NO_ANSWER, retryAfterMs, toBatches } from "./account";
import type { LogChanges } from "./changes";
import type { MyLog } from "./mine";
import { logBatchSchema, logChangeSchema, newLogSchema, SIGNED_IN_AS_HEADER, SIGNED_IN_AS_SOMEONE_ELSE } from "./wire";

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

  it("sends the log again when the film did not load in time, and gives the server's line when it never does", async () => {
    const unavailable = () => Response.json({ error: "That film didn’t load. Try again." }, { status: 503 });
    server.mockResolvedValueOnce(unavailable()).mockResolvedValueOnce(Response.json({ log: log(1) }, { status: 201 }));
    expect(await keeper.add(TESS, newLog)).toEqual({ ok: true, log: log(1) });
    expect(server).toHaveBeenCalledTimes(2);

    server.mockReset();
    server.mockImplementation(async () => unavailable());
    expect(await keeper.add(TESS, newLog)).toEqual({ ok: false, reason: "That film didn’t load. Try again." });
    expect(server).toHaveBeenCalledTimes(LOG_SAVE_TRIES);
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

    expect(await keeper.save(TESS, changes({ added: [added], changed: [{ from, to }], removed: [id(3)] }))).toEqual({ saved: [added, to], notSaved: 0, tryAgain: false, someoneElse: false, left: changes({}), refused: {} });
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
    expect(await keeper.save(TESS, changes({ changed: [{ from, to }] }))).toEqual({ saved: [], notSaved: 0, tryAgain: false, someoneElse: false, left: changes({}), refused: {} });
    expect(server).not.toHaveBeenCalled();
  });

  it("splits many logs into requests of at most LOG_BATCH_MAX, one after another", async () => {
    const added = Array.from({ length: LOG_BATCH_MAX * 2 + 1 }, (_, n) => log(n + 1));
    server.mockImplementation(async (_route, init) => Response.json({ saved: JSON.parse(init.body as string).add.map((one: { id: string }) => log(Number(one.id.slice(-12)))), removed: [], notSaved: [] }));

    const outcome = await keeper.save(TESS, changes({ added }));
    expect(outcome.notSaved).toBe(0);
    expect(outcome.saved).toHaveLength(added.length);
    expect(server.mock.calls.map((_, call) => sentBody(call).add.length)).toEqual([LOG_BATCH_MAX, LOG_BATCH_MAX, 1]);
  });

  it("starts a new request before the words pass LOG_BATCH_MAX_CHARS", () => {
    // The longest writing one stored log may hold, as an import can bring.
    const long = "x".repeat(LOG_STORED_TEXT_MAX_CHARS);
    const fit = Math.floor(LOG_BATCH_MAX_CHARS / LOG_STORED_TEXT_MAX_CHARS);
    const { batches, setAside } = toBatches(changes({ added: Array.from({ length: fit + 1 }, (_, n) => log(n + 1, { text: long, importId: id(900) })) }));
    expect(setAside).toBe(0);
    expect(batches.map((batch) => batch.add.length)).toEqual([fit, 1]);
  });

  it("counts a log the server names as not saved, and still sends the rest", async () => {
    const added = Array.from({ length: LOG_BATCH_MAX + 1 }, (_, n) => log(n + 1));
    server
      .mockResolvedValueOnce(Response.json({ saved: added.slice(1, LOG_BATCH_MAX), removed: [], notSaved: [{ id: id(1), reason: "film-not-found" }] }))
      .mockResolvedValueOnce(Response.json({ saved: added.slice(LOG_BATCH_MAX), removed: [], notSaved: [] }));

    const outcome = await keeper.save(TESS, changes({ added }));
    expect(outcome).toMatchObject({ notSaved: 1, tryAgain: false, someoneElse: false });
    expect(outcome.saved).toHaveLength(LOG_BATCH_MAX);
    expect(server).toHaveBeenCalledTimes(2);
  });

  it("stops when another person is signed in now, says so, and keeps what was saved before it", async () => {
    const added = Array.from({ length: LOG_BATCH_MAX * 2 + 1 }, (_, n) => log(n + 1));
    server
      .mockResolvedValueOnce(Response.json({ saved: added.slice(0, LOG_BATCH_MAX), removed: [], notSaved: [] }))
      .mockResolvedValueOnce(Response.json({ error: "You’re signed in as someone else in this browser now. Reload the page." }, { status: 409 }));

    const outcome = await keeper.save(TESS, changes({ added }));
    // Everything that was not saved is counted: the request that was refused, and the one that was never sent.
    expect(outcome).toMatchObject({ notSaved: LOG_BATCH_MAX + 1, tryAgain: false, someoneElse: true, left: changes({}) });
    expect(outcome.saved).toHaveLength(LOG_BATCH_MAX);
    expect(server).toHaveBeenCalledTimes(2);
  });

  it("sets aside a log the account cannot hold: no TMDB id, or an id of another kind", async () => {
    const noTmdb = log(1, { film: { filmId: "pears", title: "Pears", year: 2021 } });
    const oldId = log(2, { id: "kept-27205" });
    const oldImport = log(3, { importId: "old" });
    server.mockResolvedValueOnce(Response.json({ saved: [log(4)], removed: [], notSaved: [] }));

    const outcome = await keeper.save(TESS, changes({ added: [noTmdb, oldId, oldImport, log(4)], removed: ["kept-1"] }));
    expect(outcome).toEqual({ saved: [log(4)], notSaved: 3, tryAgain: false, someoneElse: false, left: changes({}), refused: { other: 3 } });
    expect(sentBody(0).add.map((one: { id: string }) => one.id)).toEqual([id(4)]);
    // An id of another kind was never in the account, so nothing is asked to be removed.
    expect(sentBody(0).remove).toEqual([]);
  });
});

describe("a new log whose id the account already holds", () => {
  // The first try was saved and its answer was lost. The server answers the next try with 200 and the row it has.
  it("is saved as it is when the row the account holds says what was sent", async () => {
    server.mockResolvedValueOnce(Response.json({ log: log(1) }, { status: 200 }));
    expect(await keeper.add(TESS, newLog)).toEqual({ ok: true, log: log(1) });
    expect(server).toHaveBeenCalledTimes(1);
  });

  it("changes the row to what the form holds now, and only then says it is saved", async () => {
    const edited = newLogSchema.parse({ id: id(1), tmdbId: 27205, watchedOn: "2026-03-01", rating: 2.5, text: "Changed my mind.", onlyMe: true });
    const stored = log(1, { rating: 4, text: "", where: "Prism Cinema" });
    const afterChange = log(1, { rating: 2.5, text: "Changed my mind.", onlyMe: true });
    server.mockResolvedValueOnce(Response.json({ log: stored }, { status: 200 })).mockResolvedValueOnce(Response.json({ log: afterChange }));

    expect(await keeper.add(TESS, edited)).toEqual({ ok: true, log: afterChange });
    expect(server.mock.calls[1][0]).toBe(`/api/v1/me/logs/${id(1)}`);
    expect(server.mock.calls[1][1].method).toBe("PATCH");
    expect(sentAs(1)).toBe(TESS);
    // Only what differs, and a part the form no longer has is taken away.
    expect(sentBody(1)).toEqual({ rating: 2.5, text: "Changed my mind.", onlyMe: true, where: null });
    expect(logChangeSchema.safeParse(sentBody(1)).success).toBe(true);
  });

  it("sends the details line again, with what was corrected by hand, when the line or anything sorted from it differs", async () => {
    const edited = newLogSchema.parse({
      id: id(1),
      tmdbId: 27205,
      watchedOn: "2026-03-01",
      rating: 4,
      text: "",
      detailsLine: "Sam’s place, again",
      detailsFix: { moved: [{ text: "Sam’s place", to: "where" }] },
    });
    // The first try was saved before the person moved the place and wrote "again".
    const stored = log(1, { detailsLine: "Sam’s place", versionNote: "Sam’s place" });
    const afterChange = log(1, { detailsLine: "Sam’s place, again", where: "Sam’s place", rewatch: true });
    server.mockResolvedValueOnce(Response.json({ log: stored }, { status: 200 })).mockResolvedValueOnce(Response.json({ log: afterChange }));

    expect(await keeper.add(TESS, edited)).toEqual({ ok: true, log: afterChange });
    expect(sentBody(1)).toMatchObject({ detailsLine: "Sam’s place, again", detailsFix: { moved: [{ text: "Sam’s place", to: "where" }] } });
    // The server sorts that body into exactly what the form holds now.
    expect(logChangeSchema.parse(sentBody(1))).toMatchObject({ where: "Sam’s place", versionNote: null, rewatch: true });
  });

  it("changes nothing when the saved row already holds the same line, and takes a saved line away when the form has none now", async () => {
    const same = newLogSchema.parse({ id: id(1), tmdbId: 27205, watchedOn: "2026-03-01", rating: 4, text: "", detailsLine: "at home, again" });
    server.mockResolvedValueOnce(Response.json({ log: log(1, { detailsLine: "at home, again", howWatched: "home", rewatch: true }) }, { status: 200 }));
    expect((await keeper.add(TESS, same)).ok).toBe(true);
    expect(server).toHaveBeenCalledTimes(1);

    server.mockReset();
    server
      .mockResolvedValueOnce(Response.json({ log: log(1, { detailsLine: "at home, again", howWatched: "home", rewatch: true }) }, { status: 200 }))
      .mockResolvedValueOnce(Response.json({ log: log(1) }));
    await keeper.add(TESS, newLog);
    expect(sentBody(1)).toEqual({ howWatched: null, rewatch: false, detailsLine: null });
    expect(logChangeSchema.safeParse(sentBody(1)).success).toBe(true);
  });

  it("is not called saved when the change is refused or gets no answer", async () => {
    const edited = newLogSchema.parse({ id: id(1), tmdbId: 27205, watchedOn: "2026-03-01", rating: 2, text: "" });
    server.mockResolvedValueOnce(Response.json({ log: log(1) }, { status: 200 })).mockRejectedValue(new TypeError("Failed to fetch"));

    expect(await keeper.add(TESS, edited)).toEqual({ ok: false, reason: NO_ANSWER });
    expect(server).toHaveBeenCalledTimes(1 + LOG_SAVE_TRIES);
  });

  it("is not saved when the row the account holds is of another film", async () => {
    const other = log(1, { film: { filmId: "tmdb-600", tmdbId: 600, title: "Pears", year: 2021 } });
    server.mockResolvedValueOnce(Response.json({ log: other }, { status: 200 }));
    expect(await keeper.add(TESS, newLog)).toEqual({ ok: false, reason: ID_USED });
    expect(server).toHaveBeenCalledTimes(1);
  });
});

describe("who is signed in now", () => {
  it("says so when the server answers that it is someone else, or nobody", async () => {
    server.mockResolvedValueOnce(Response.json({ error: SIGNED_IN_AS_SOMEONE_ELSE }, { status: 409 }));
    expect(await keeper.add(TESS, newLog)).toEqual({ ok: false, reason: SIGNED_IN_AS_SOMEONE_ELSE, someoneElse: true });

    server.mockResolvedValueOnce(Response.json({ error: "Sign in first." }, { status: 401 }));
    expect(await keeper.add(TESS, newLog)).toMatchObject({ ok: false, someoneElse: true });

    server.mockResolvedValueOnce(Response.json({ error: "Sign in first." }, { status: 401 }));
    expect(await keeper.save(TESS, changes({ added: [log(1)] }))).toEqual({ saved: [], notSaved: 1, tryAgain: false, someoneElse: true, left: changes({}), refused: { other: 1 } });
  });
});

describe("how many logs the account holds", () => {
  it("reads once more when the pages do not add up to the total, and then gives what was read", async () => {
    server
      .mockResolvedValueOnce(Response.json({ keptIn: "account", person: TESS, logs: [log(1)], next: null, total: 2 }))
      .mockResolvedValueOnce(Response.json({ keptIn: "account", person: TESS, logs: [log(1), log(2)], next: null, total: 2 }));
    expect(await keeper.load()).toEqual({ keptIn: "account", person: TESS, logs: [log(1), log(2)] });

    // Still not the total the second time: what was read shows, and nothing is asked a third time or written.
    server.mockReset();
    server.mockImplementation(async () => Response.json({ keptIn: "account", person: TESS, logs: [log(1)], next: null, total: 5 }));
    expect(await keeper.load()).toEqual({ keptIn: "account", person: TESS, logs: [log(1)] });
    expect(server).toHaveBeenCalledTimes(2);
    expect(server.mock.calls.every(([, init]) => init.method === "GET")).toBe(true);
  });
});

describe("an import the account does not take all of", () => {
  const echo = async (_route: string, init: RequestInit) =>
    Response.json({ saved: JSON.parse(init.body as string).add.map((one: { id: string }) => log(Number(one.id.slice(-12)))), removed: [], notSaved: [] });

  it("sets aside a log the server's rules refuse, such as a day that does not exist, and sends the rest", async () => {
    server.mockImplementation(echo);
    const outcome = await keeper.save(TESS, changes({ added: [log(1), log(2, { watchedOn: "2026-02-30" }), log(3)] }));

    expect(outcome).toMatchObject({ notSaved: 1, tryAgain: false, someoneElse: false });
    expect(outcome.saved).toEqual([log(1), log(3)]);
    expect(sentBody(0).add.map((one: { id: string }) => one.id)).toEqual([id(1), id(3)]);
    expect(logBatchSchema.safeParse(sentBody(0)).success).toBe(true);
  });

  it("goes on past a request the server refuses, and counts its logs as not saved", async () => {
    const added = Array.from({ length: LOG_BATCH_MAX * 2 + 1 }, (_, n) => log(n + 1));
    server
      .mockResolvedValueOnce(Response.json({ error: "That can’t be saved." }, { status: 400 }))
      .mockImplementation(echo);

    const outcome = await keeper.save(TESS, changes({ added }));
    expect(server).toHaveBeenCalledTimes(3);
    expect(outcome).toMatchObject({ notSaved: LOG_BATCH_MAX, tryAgain: false, someoneElse: false });
    expect(outcome.saved).toHaveLength(LOG_BATCH_MAX + 1);
  });

  it("says importing again may help when the site cannot be reached, and counts everything not sent", async () => {
    const added = Array.from({ length: LOG_BATCH_MAX * 2 + 1 }, (_, n) => log(n + 1));
    server.mockImplementationOnce(echo).mockRejectedValue(new TypeError("Failed to fetch"));

    const outcome = await keeper.save(TESS, changes({ added }));
    expect(server).toHaveBeenCalledTimes(2);
    expect(outcome).toMatchObject({ notSaved: LOG_BATCH_MAX + 1, tryAgain: true, someoneElse: false });
    expect(outcome.saved).toHaveLength(LOG_BATCH_MAX);
  });

  it("says importing again may help when the server fails, or a film did not load just now", async () => {
    server.mockResolvedValueOnce(Response.json({ error: "That didn’t save. Try again." }, { status: 500 }));
    expect(await keeper.save(TESS, changes({ added: [log(1)] }))).toMatchObject({ notSaved: 1, tryAgain: true });

    server.mockResolvedValueOnce(Response.json({ saved: [], removed: [], notSaved: [{ id: id(1), reason: "film-unavailable" }] }));
    expect(await keeper.save(TESS, changes({ added: [log(1)] }))).toMatchObject({ notSaved: 1, tryAgain: true });

    server.mockResolvedValueOnce(Response.json({ saved: [], removed: [], notSaved: [{ id: id(1), reason: "too-much-text" }] }));
    expect(await keeper.save(TESS, changes({ added: [log(1)] }))).toMatchObject({ notSaved: 1, tryAgain: false });
  });

  it("puts at most LOG_BATCH_IMPORTS_MAX imports in one request", () => {
    const added = Array.from({ length: LOG_BATCH_IMPORTS_MAX + 2 }, (_, n) => log(n + 1, { importId: id(900 + n) }));
    const { batches, setAside } = toBatches(changes({ added }));
    expect(setAside).toBe(0);
    expect(batches.map((batch) => batch.add.length)).toEqual([LOG_BATCH_IMPORTS_MAX, 2]);
    for (const batch of batches) expect(logBatchSchema.safeParse(batch).success).toBe(true);
  });
});

describe("how far sending changes has got", () => {
  const echo = async (_route: string, init: RequestInit) =>
    Response.json({ saved: JSON.parse(init.body as string).add.map((one: { id: string }) => log(Number(one.id.slice(-12)))), removed: [], notSaved: [] });

  it("is told after every request: how many are saved, of how many", async () => {
    const added = Array.from({ length: LOG_BATCH_MAX * 2 + 1 }, (_, n) => log(n + 1));
    server.mockImplementation(echo);
    const progress: { done: number; total: number }[] = [];

    await keeper.save(TESS, changes({ added }), (now) => progress.push(now));
    const total = added.length;
    expect(progress).toEqual([{ done: LOG_BATCH_MAX, total }, { done: LOG_BATCH_MAX * 2, total }, { done: total, total }]);
  });

  it("does not count a log the server did not save, or a request that failed", async () => {
    const added = Array.from({ length: LOG_BATCH_MAX * 2 }, (_, n) => log(n + 1));
    server
      .mockResolvedValueOnce(Response.json({ saved: [], removed: [], notSaved: [{ id: id(1), reason: "full" }] }))
      .mockResolvedValueOnce(Response.json({ error: "That didn’t save. Try again." }, { status: 500 }));
    const progress: { done: number; total: number }[] = [];

    await keeper.save(TESS, changes({ added }), (now) => progress.push(now));
    expect(progress).toEqual([{ done: LOG_BATCH_MAX - 1, total: LOG_BATCH_MAX * 2 }]);
  });
});

describe("what is left to send again", () => {
  const echo = async (_route: string, init: RequestInit) =>
    Response.json({ saved: JSON.parse(init.body as string).add.map((one: { id: string }) => log(Number(one.id.slice(-12)))), removed: [], notSaved: [] });

  it("is exactly the request the server failed on, and none of the logs that were saved", async () => {
    const added = Array.from({ length: LOG_BATCH_MAX * 3 }, (_, n) => log(n + 1));
    server
      .mockImplementationOnce(echo)
      .mockResolvedValueOnce(Response.json({ error: "That didn’t save. Try again." }, { status: 503 }))
      .mockImplementation(echo);

    const outcome = await keeper.save(TESS, changes({ added }));
    expect(server).toHaveBeenCalledTimes(3);
    expect(outcome).toMatchObject({ notSaved: LOG_BATCH_MAX, tryAgain: true, refused: {} });
    expect(outcome.left).toEqual(changes({ added: added.slice(LOG_BATCH_MAX, LOG_BATCH_MAX * 2) }));
    expect(outcome.saved).toHaveLength(LOG_BATCH_MAX * 2);

    // Trying again is sending `left`, which is one request of those logs and no others.
    server.mockClear();
    const again = await keeper.save(TESS, outcome.left);
    expect(server).toHaveBeenCalledTimes(1);
    expect(sentBody(0).add.map((one: { id: string }) => one.id)).toEqual(added.slice(LOG_BATCH_MAX, LOG_BATCH_MAX * 2).map((one) => one.id));
    expect(again).toMatchObject({ notSaved: 0, tryAgain: false, left: changes({}) });
  });

  it("is everything from the request that got no answer on, with its changes and removals", async () => {
    const added = Array.from({ length: LOG_BATCH_MAX }, (_, n) => log(n + 1));
    const [from, to] = [log(900), log(900, { rating: 2 })];
    server.mockImplementationOnce(echo).mockRejectedValue(new TypeError("Failed to fetch"));

    const outcome = await keeper.save(TESS, changes({ added, changed: [{ from, to }], removed: [id(901)] }));
    expect(outcome.left).toEqual(changes({ changed: [{ from, to }], removed: [id(901)] }));
    expect(outcome).toMatchObject({ notSaved: 2, tryAgain: true });
  });

  it("holds nothing the server refused for good, which is counted by its reason", async () => {
    const added = [log(1), log(2), log(3), log(4), log(5)];
    server.mockResolvedValueOnce(
      Response.json({
        saved: [log(5)],
        removed: [],
        notSaved: [
          { id: id(1), reason: "film-not-found" },
          { id: id(2), reason: "full" },
          { id: id(3), reason: "too-much-text" },
          { id: id(4), reason: "not-found" },
        ],
      }),
    );

    const outcome = await keeper.save(TESS, changes({ added }));
    expect(outcome).toMatchObject({ notSaved: 4, tryAgain: false, left: changes({}) });
    expect(outcome.refused).toEqual({ "film-not-found": 1, full: 1, "too-much-text": 1, other: 1 });
  });

  it("counts a request the server refuses outright as refused for good, and one it failed on as left", async () => {
    const added = Array.from({ length: LOG_BATCH_MAX + 1 }, (_, n) => log(n + 1));
    server
      .mockResolvedValueOnce(Response.json({ error: "Check what you sent." }, { status: 400 }))
      .mockResolvedValueOnce(new Response("<html>Bad gateway</html>", { status: 502 }));

    const outcome = await keeper.save(TESS, changes({ added }));
    expect(outcome.refused).toEqual({ other: LOG_BATCH_MAX });
    expect(outcome.left).toEqual(changes({ added: added.slice(LOG_BATCH_MAX) }));
    expect(outcome).toMatchObject({ notSaved: LOG_BATCH_MAX + 1, tryAgain: true });
  });

  it("does not count a log to remove that the account no longer holds: it is gone, as asked", async () => {
    server.mockResolvedValueOnce(Response.json({ saved: [], removed: [id(1)], notSaved: [{ id: id(2), reason: "not-found" }] }));
    const progress: { done: number; total: number }[] = [];

    const outcome = await keeper.save(TESS, changes({ removed: [id(1), id(2)] }), (now) => progress.push(now));
    expect(outcome).toMatchObject({ notSaved: 0, tryAgain: false, refused: {} });
    expect(progress).toEqual([{ done: 2, total: 2 }]);
  });
});

describe("a film that did not load in time", () => {
  it("has its log sent once more after every other request, and then it is saved", async () => {
    const added = Array.from({ length: LOG_BATCH_MAX + 1 }, (_, n) => log(n + 1));
    server
      .mockResolvedValueOnce(
        Response.json({ saved: added.slice(2, LOG_BATCH_MAX), removed: [], notSaved: [{ id: id(1), reason: "film-unavailable" }, { id: id(2), reason: "film-unavailable" }] }),
      )
      .mockResolvedValueOnce(Response.json({ saved: added.slice(LOG_BATCH_MAX), removed: [], notSaved: [] }))
      .mockResolvedValueOnce(Response.json({ saved: added.slice(0, 2), removed: [], notSaved: [] }));
    const progress: number[] = [];

    const outcome = await keeper.save(TESS, changes({ added }), ({ done }) => progress.push(done));
    expect(server).toHaveBeenCalledTimes(3);
    // The third request holds the two logs whose film did not load, and nothing that was saved.
    expect(sentBody(2).add.map((one: { id: string }) => one.id)).toEqual([id(1), id(2)]);
    expect(outcome).toMatchObject({ notSaved: 0, tryAgain: false, left: changes({}), refused: {} });
    expect(outcome.saved).toHaveLength(LOG_BATCH_MAX + 1);
    expect(progress).toEqual([LOG_BATCH_MAX - 2, LOG_BATCH_MAX - 1, LOG_BATCH_MAX + 1]);
  });

  it("is sent LOG_BATCH_FILM_TRIES times and no more, and is then left for the person to try again", async () => {
    server.mockImplementation(async () => Response.json({ saved: [], removed: [], notSaved: [{ id: id(1), reason: "film-unavailable" }] }));

    const outcome = await keeper.save(TESS, changes({ added: [log(1)] }));
    expect(server).toHaveBeenCalledTimes(LOG_BATCH_FILM_TRIES);
    expect(outcome).toMatchObject({ notSaved: 1, tryAgain: true, refused: {} });
    expect(outcome.left).toEqual(changes({ added: [log(1)] }));
  });
});

describe("a server that asks the browser to slow down, or times out", () => {
  const echo = async (_route: string, init: RequestInit) =>
    Response.json({ saved: JSON.parse(init.body as string).add.map((one: { id: string }) => log(Number(one.id.slice(-12)))), removed: [], notSaved: [] });
  const slowDown = (retryAfter?: string) =>
    new Response("Too many requests", { status: 429, headers: retryAfter === undefined ? {} : { "Retry-After": retryAfter } });
  const added = Array.from({ length: LOG_BATCH_MAX * 3 }, (_, n) => log(n + 1));

  it("waits as long as a short Retry-After says, sends the same request again, and carries on by itself", async () => {
    server.mockImplementationOnce(echo).mockResolvedValueOnce(slowDown("7")).mockImplementation(echo);

    const outcome = await keeper.save(TESS, changes({ added }));
    expect(waits).toEqual([7000]);
    expect(server).toHaveBeenCalledTimes(4);
    // The request that was told to wait is the one sent again, log for log.
    expect(sentBody(2)).toEqual(sentBody(1));
    expect(outcome).toMatchObject({ notSaved: 0, tryAgain: false, left: changes({}), refused: {} });
    expect(outcome.askedToWaitMs).toBeUndefined();
    expect(outcome.saved).toHaveLength(added.length);
  });

  it("stops at a wait longer than LOG_BATCH_WAIT_MAX_MS, keeps everything not yet saved to send again, and says how long", async () => {
    const long = LOG_BATCH_WAIT_MAX_MS / 1000 + 240;
    server.mockImplementationOnce(echo).mockResolvedValueOnce(slowDown(String(long)));

    const outcome = await keeper.save(TESS, changes({ added }));
    expect(waits).toEqual([]);
    // The third request is not sent: it would be told the same.
    expect(server).toHaveBeenCalledTimes(2);
    expect(outcome.left).toEqual(changes({ added: added.slice(LOG_BATCH_MAX) }));
    // Never refused for good: trying again later adds them.
    expect(outcome).toMatchObject({ notSaved: LOG_BATCH_MAX * 2, tryAgain: true, refused: {}, askedToWaitMs: long * 1000 });
  });

  it("stops, with no time to give, when it is told to slow down and not for how long", async () => {
    server.mockResolvedValueOnce(slowDown());
    const outcome = await keeper.save(TESS, changes({ added }));
    expect(server).toHaveBeenCalledTimes(1);
    expect(outcome).toMatchObject({ notSaved: added.length, tryAgain: true, refused: {}, askedToWaitMs: null });
    expect(outcome.left).toEqual(changes({ added }));
  });

  it("waits at most LOG_BATCH_WAITS_MAX times for one write, and then stops", async () => {
    server.mockImplementation(async () => slowDown("1"));
    const outcome = await keeper.save(TESS, changes({ added: [log(1)] }));
    expect(waits).toHaveLength(LOG_BATCH_WAITS_MAX);
    expect(server).toHaveBeenCalledTimes(LOG_BATCH_WAITS_MAX + 1);
    expect(outcome).toMatchObject({ notSaved: 1, tryAgain: true, refused: {}, askedToWaitMs: 1000 });
  });

  it("keeps the logs of a request that timed out (408) to send again, and still sends the rest", async () => {
    server.mockImplementationOnce(echo).mockResolvedValueOnce(new Response("Request Timeout", { status: 408 })).mockImplementation(echo);
    const outcome = await keeper.save(TESS, changes({ added }));
    expect(server).toHaveBeenCalledTimes(3);
    expect(outcome.left).toEqual(changes({ added: added.slice(LOG_BATCH_MAX, LOG_BATCH_MAX * 2) }));
    expect(outcome).toMatchObject({ notSaved: LOG_BATCH_MAX, tryAgain: true, refused: {} });
  });

  it("reads Retry-After as seconds or as a date", () => {
    const now = Date.parse("2026-12-23T10:00:00.000Z");
    expect(retryAfterMs("120", now)).toBe(120_000);
    expect(retryAfterMs("0", now)).toBe(0);
    expect(retryAfterMs("Wed, 23 Dec 2026 10:05:00 GMT", now)).toBe(300_000);
    // A date that has passed asks for no wait.
    expect(retryAfterMs("Wed, 23 Dec 2026 09:00:00 GMT", now)).toBe(0);
    expect(retryAfterMs(null, now)).toBeNull();
    expect(retryAfterMs("", now)).toBeNull();
    expect(retryAfterMs("soon", now)).toBeNull();
  });
});

describe("one log, when the server asks to slow down (429)", () => {
  const TOO_MANY = "That’s too many in a short time. Try again in 3 seconds.";
  /** The server's answer to a person over a rate limit (lib/limits), with how many seconds to wait. */
  const slowDown = (seconds: number | null, error = TOO_MANY) =>
    Response.json({ error }, { status: 429, headers: seconds === null ? {} : { "Retry-After": String(seconds) } });

  it("waits as long as it was told, and sends the same log again", async () => {
    server.mockResolvedValueOnce(slowDown(3)).mockResolvedValueOnce(Response.json({ log: log(1) }, { status: 201 }));
    expect(await keeper.add(TESS, newLog)).toEqual({ ok: true, log: log(1) });
    expect(waits).toEqual([3000]);
    expect([sentBody(0).id, sentBody(1).id]).toEqual([id(1), id(1)]);
  });

  it("gives the server's line at once for a longer wait, even one a batch would sit through", async () => {
    const line = "That’s too many in a short time. Try again in 16 seconds.";
    expect(LOG_SAVE_WAIT_MAX_MS).toBeLessThan(LOG_BATCH_WAIT_MAX_MS);
    server.mockResolvedValueOnce(slowDown(LOG_SAVE_WAIT_MAX_MS / 1000 + 1, line));
    expect(await keeper.add(TESS, newLog)).toEqual({ ok: false, reason: line });
    expect(server).toHaveBeenCalledTimes(1);
    expect(waits).toEqual([]);
  });

  it("waits LOG_SAVE_WAITS_MAX times and no more, then gives the server's line", async () => {
    server.mockImplementation(async () => slowDown(3));
    expect(await keeper.add(TESS, newLog)).toEqual({ ok: false, reason: TOO_MANY });
    expect(server).toHaveBeenCalledTimes(LOG_SAVE_WAITS_MAX + 1);
    expect(waits).toEqual(Array(LOG_SAVE_WAITS_MAX).fill(3000));
  });

  it("gives the server's line when the answer does not say how long", async () => {
    server.mockResolvedValueOnce(slowDown(null));
    expect(await keeper.add(TESS, newLog)).toEqual({ ok: false, reason: TOO_MANY });
    expect(waits).toEqual([]);
  });
});

describe("changing and removing one log", () => {
  const sentTo = (call: number) => [server.mock.calls[call][1].method, server.mock.calls[call][0]];

  it("sends a change to the log's own address, in a way that is finished if the page is left", async () => {
    server.mockResolvedValueOnce(Response.json({ log: log(1, { rating: 2 }) }));
    expect(await keeper.change(TESS, id(1), { rating: 2 })).toEqual({ ok: true, log: log(1, { rating: 2 }) });
    expect(sentTo(0)).toEqual(["PATCH", `/api/v1/me/logs/${id(1)}`]);
    expect(sentBody(0)).toEqual({ rating: 2 });
    expect(sentAs(0)).toBe(TESS);
    expect(server.mock.calls[0][1].keepalive).toBe(true);
  });

  it("removes a log at its own address the same way, and takes a log that is gone already as removed", async () => {
    server.mockResolvedValueOnce(Response.json({ removed: id(1) }));
    expect(await keeper.remove(TESS, id(1))).toEqual({ ok: true });
    expect(sentTo(0)).toEqual(["DELETE", `/api/v1/me/logs/${id(1)}`]);
    expect(sentAs(0)).toBe(TESS);
    expect(server.mock.calls[0][1].keepalive).toBe(true);

    server.mockResolvedValueOnce(Response.json({ error: "That log wasn’t found." }, { status: 404 }));
    expect(await keeper.remove(TESS, id(1))).toEqual({ ok: true });
  });

  it("gives the server's own line when it refuses to remove, and says when it is someone else", async () => {
    server.mockResolvedValueOnce(Response.json({ error: "Logs can’t be saved on this copy yet." }, { status: 503 }));
    expect(await keeper.remove(TESS, id(1))).toEqual({ ok: false, reason: "Logs can’t be saved on this copy yet." });
    expect(server).toHaveBeenCalledTimes(1);

    server.mockResolvedValueOnce(Response.json({ error: SIGNED_IN_AS_SOMEONE_ELSE }, { status: 409 }));
    expect(await keeper.remove(TESS, id(1))).toEqual({ ok: false, reason: SIGNED_IN_AS_SOMEONE_ELSE, someoneElse: true });
  });

  it("asks again when no answer comes, LOG_SAVE_TRIES times at most, and then does not claim the log is or is not gone", async () => {
    server.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce(Response.json({ removed: id(1) }));
    expect(await keeper.remove(TESS, id(1))).toEqual({ ok: true });
    expect(waits).toEqual([LOG_SAVE_RETRY_WAIT_MS]);

    server.mockReset().mockRejectedValue(new TypeError("Failed to fetch"));
    expect(await keeper.remove(TESS, id(1))).toEqual({ ok: false, reason: NO_ANSWER });
    expect(server).toHaveBeenCalledTimes(LOG_SAVE_TRIES);
  });

  it("waits out a short pause the server asks for before a removal, and gives its line for a long one", async () => {
    const slowDown = (seconds: number) => Response.json({ error: "Slow down." }, { status: 429, headers: { "Retry-After": String(seconds) } });
    server.mockResolvedValueOnce(slowDown(LOG_SAVE_WAIT_MAX_MS / 1000)).mockResolvedValueOnce(Response.json({ removed: id(1) }));
    expect(await keeper.remove(TESS, id(1))).toEqual({ ok: true });
    expect(waits).toEqual([LOG_SAVE_WAIT_MAX_MS]);

    server.mockResolvedValueOnce(slowDown(LOG_SAVE_WAIT_MAX_MS / 1000 + 60));
    expect(await keeper.remove(TESS, id(1))).toEqual({ ok: false, reason: "Slow down." });
  });
});
