import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SIGNED_IN_AS_HEADER, SIGNED_IN_AS_SOMEONE_ELSE } from "@/lib/api/signed-in-as";
import { NO_ANSWER } from "@/lib/api/ask";
import { SAVED_BATCH_MAX } from "@/lib/config";
import { CANNOT_SAVE, savedAccount, savedChanges } from "./account";
import type { SavedFilm } from "./model";

// The browser's side of the Want to watch routes, with a made-up server. Every film is made up.

const TESS = "11111111-1111-4111-8111-111111111111";
const SAVED = "/api/v1/me/saved";

/** A film as the browser shows it before the server has answered. */
const film = (n: number, extra: Partial<SavedFilm> = {}): SavedFilm => ({ filmId: `tmdb-${n}`, tmdbId: n, title: `Film ${n}`, inCatalogue: true, savedAt: "2026-12-01T10:00:00.000Z", ...extra });
/** The same film as the server saved it: it has the year, which only the film's row knows. */
const saved = (n: number): SavedFilm => ({ ...film(n), year: 1979 });

const server = vi.fn<(route: string, init: RequestInit) => Promise<Response>>();
/** What was sent, as a test reads it. */
const sent = () => server.mock.calls.map(([route, init]) => ({ method: init.method, route, body: init.body === undefined ? undefined : JSON.parse(init.body as string) }));

beforeEach(() => {
  server.mockReset();
  vi.stubGlobal("fetch", server);
});
afterEach(() => vi.unstubAllGlobals());

describe("savedChanges", () => {
  it("finds the films added and the films taken off", () => {
    expect(savedChanges([film(1), film(2)], [film(2), film(3)])).toEqual({ added: [film(3)], removed: [film(1)] });
    expect(savedChanges([film(1)], [film(1)])).toEqual({ added: [], removed: [] });
  });

  it("knows a film by its TMDB id whatever page it was saved from", () => {
    expect(savedChanges([saved(1)], [film(1, { filmId: "orbit" })])).toEqual({ added: [], removed: [] });
  });
});

describe("load", () => {
  it("gives what the account holds and who the server took the person to be", async () => {
    server.mockResolvedValueOnce(Response.json({ keptIn: "account", person: TESS, films: [saved(1)] }));
    expect(await savedAccount.load()).toEqual({ keptIn: "account", person: TESS, value: [saved(1)] });
    expect(sent()).toEqual([{ method: "GET", route: SAVED, body: undefined }]);
  });

  it("says the browser keeps the list on a copy with no database", async () => {
    server.mockResolvedValueOnce(Response.json({ keptIn: "browser" }));
    expect(await savedAccount.load()).toEqual({ keptIn: "browser" });
  });

  it("is failed for no answer, a refusal, and an answer of another shape", async () => {
    server.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await savedAccount.load()).toBe("failed");
    server.mockResolvedValueOnce(Response.json({ error: "The site didn’t answer. Nothing was changed. Try again." }, { status: 503 }));
    expect(await savedAccount.load()).toBe("failed");
    server.mockResolvedValueOnce(Response.json({ keptIn: "account", films: [] }));
    expect(await savedAccount.load()).toBe("failed");
  });
});

describe("send", () => {
  it("saves one film with one PUT, says whose list this page shows, and gives the row the server saved", async () => {
    server.mockResolvedValueOnce(Response.json({ film: saved(2) }, { status: 201 }));
    expect(await savedAccount.send(TESS, [saved(1)], [saved(1), film(2)])).toEqual({ ok: true, value: [saved(1), saved(2)] });
    expect(sent()).toEqual([{ method: "PUT", route: `${SAVED}/2`, body: { savedAt: "2026-12-01T10:00:00.000Z" } }]);
    expect(new Headers(server.mock.calls[0][1].headers).get(SIGNED_IN_AS_HEADER)).toBe(TESS);
    // The button says saved before the answer, so the browser finishes sending it after the page has gone.
    expect(server.mock.calls[0][1].keepalive).toBe(true);
  });

  it("takes one film off with one DELETE, and a film that was not there is done", async () => {
    server.mockResolvedValueOnce(Response.json({ removed: 1 }));
    expect(await savedAccount.send(TESS, [saved(1), saved(2)], [saved(2)])).toEqual({ ok: true, value: [saved(2)] });
    expect(sent()).toEqual([{ method: "DELETE", route: `${SAVED}/1`, body: undefined }]);
    expect(server.mock.calls[0][1].keepalive).toBe(true);

    server.mockResolvedValueOnce(Response.json({ error: "That film isn’t in Want to watch." }, { status: 404 }));
    expect(await savedAccount.send(TESS, [saved(1), saved(2)], [saved(2)])).toEqual({ ok: true, value: [saved(2)] });
  });

  it("sends nothing when nothing changed", async () => {
    const before = [saved(1)];
    expect(await savedAccount.send(TESS, before, [film(1)])).toEqual({ ok: true, value: before });
    expect(server).not.toHaveBeenCalled();
  });

  it("gives the server's own line when it refuses", async () => {
    server.mockResolvedValueOnce(Response.json({ error: "Want to watch is full. Remove a film first." }, { status: 409 }));
    expect(await savedAccount.send(TESS, [], [film(1)])).toEqual({ ok: false, reason: "Want to watch is full. Remove a film first." });
  });

  it("does not say saved or not saved when there was no answer", async () => {
    server.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await savedAccount.send(TESS, [], [film(1)])).toEqual({ ok: false, reason: NO_ANSWER });
    // An answer that is not the saved film is no answer either.
    server.mockResolvedValueOnce(Response.json({ film: { title: 4 } }));
    expect(await savedAccount.send(TESS, [], [film(1)])).toEqual({ ok: false, reason: NO_ANSWER });
  });

  it("says so when someone else is signed in now, or nobody is", async () => {
    server.mockResolvedValueOnce(Response.json({ error: SIGNED_IN_AS_SOMEONE_ELSE }, { status: 409 }));
    expect(await savedAccount.send(TESS, [], [film(1)])).toEqual({ ok: false, reason: SIGNED_IN_AS_SOMEONE_ELSE, someoneElse: true });
    server.mockResolvedValueOnce(Response.json({ error: "Sign in first." }, { status: 401 }));
    expect(await savedAccount.send(TESS, [saved(1)], [])).toEqual({ ok: false, reason: "Sign in first.", someoneElse: true });
  });

  it("sends nothing for a film with no TMDB id, which the account cannot hold", async () => {
    const madeUp: SavedFilm = { filmId: "orbit", title: "Orbit", inCatalogue: true, savedAt: "2026-12-01T10:00:00.000Z" };
    expect(await savedAccount.send(TESS, [], [madeUp])).toEqual({ ok: false, reason: CANNOT_SAVE });
    expect(await savedAccount.send(TESS, [], [film(1), madeUp])).toEqual({ ok: false, reason: CANNOT_SAVE });
    expect(server).not.toHaveBeenCalled();
  });

  it("leaves out a moment the server would refuse, so the film is still saved", async () => {
    server.mockResolvedValueOnce(Response.json({ film: saved(1) }, { status: 201 }));
    await savedAccount.send(TESS, [], [film(1, { savedAt: "1066-10-14T09:00:00.000Z" })]);
    expect(sent()[0].body).toEqual({});
  });

  it("sends more than one film through the batch route, SAVED_BATCH_MAX at a time, the films to take off first", async () => {
    const before = [saved(1), saved(2)];
    const added = Array.from({ length: SAVED_BATCH_MAX }, (_, n) => film(100 + n));
    server.mockImplementation(async (_route, init) => {
      const body = JSON.parse(init.body as string) as { add: { tmdbId: number }[]; remove: number[] };
      return Response.json({ saved: body.add.map((one) => saved(one.tmdbId)), removed: body.remove, notSaved: [] });
    });

    const outcome = await savedAccount.send(TESS, before, [saved(2), ...added]);
    expect(outcome).toEqual({ ok: true, value: [saved(2), ...added.map((one) => saved(one.tmdbId!))] });
    expect(sent().map(({ method, route }) => ({ method, route }))).toEqual([
      { method: "POST", route: `${SAVED}/batch` },
      { method: "POST", route: `${SAVED}/batch` },
    ]);
    const [first, second] = sent().map(({ body }) => body as { add: { tmdbId: number; savedAt: string }[]; remove: number[] });
    expect(first.remove).toEqual([1]);
    expect(first.add).toHaveLength(SAVED_BATCH_MAX - 1);
    expect(first.add[0]).toEqual({ tmdbId: 100, savedAt: "2026-12-01T10:00:00.000Z" });
    expect(second).toEqual({ add: [{ tmdbId: 100 + SAVED_BATCH_MAX - 1, savedAt: "2026-12-01T10:00:00.000Z" }], remove: [] });
  });

  it("is not kept when a batch left a film out, and a film to take off that was not there is done", async () => {
    server.mockResolvedValueOnce(Response.json({ saved: [saved(3)], removed: [], notSaved: [{ tmdbId: 1, reason: "not-found" }, { tmdbId: 2, reason: "not-found" }] }));
    expect(await savedAccount.send(TESS, [saved(1), saved(2)], [film(3)])).toEqual({ ok: true, value: [saved(3)] });

    server.mockResolvedValueOnce(Response.json({ saved: [saved(3)], removed: [], notSaved: [{ tmdbId: 4, reason: "full" }] }));
    expect(await savedAccount.send(TESS, [], [film(3), film(4)])).toEqual({ ok: false, reason: "Want to watch is full. Remove a film first." });
  });

  it("stops at a batch request that got no answer", async () => {
    const added = Array.from({ length: SAVED_BATCH_MAX * 2 }, (_, n) => film(100 + n));
    server.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await savedAccount.send(TESS, [], added)).toEqual({ ok: false, reason: NO_ANSWER });
    expect(server).toHaveBeenCalledTimes(1);
  });
});
