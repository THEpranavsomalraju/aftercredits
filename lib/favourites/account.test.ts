import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NO_ANSWER } from "@/lib/api/ask";
import { SIGNED_IN_AS_HEADER, SIGNED_IN_AS_SOMEONE_ELSE } from "@/lib/api/signed-in-as";
import { CANNOT_KEEP_FAVOURITE, FAVOURITE_DID_NOT_LOAD, FAVOURITE_NOT_FOUND, favouritesAccount } from "./account";
import type { Favourite } from "./model";

// The browser's side of the favourites routes, with a made-up server. Every film is made up.

const TESS = "11111111-1111-4111-8111-111111111111";
const ROUTE = "/api/v1/me/favourites";

/** A film as the browser shows it before the server has answered. */
const film = (n: number): Favourite => ({ filmId: `tmdb-${n}`, tmdbId: n, title: `Film ${n}`, inCatalogue: true });
/** The same film as the server saved it: it has the year, which only the film's row knows. */
const saved = (n: number): Favourite => ({ ...film(n), year: 1979 });

const server = vi.fn<(route: string, init: RequestInit) => Promise<Response>>();
/** What was sent, as a test reads it. */
const sent = () => server.mock.calls.map(([route, init]) => ({ method: init.method, route, body: init.body === undefined ? undefined : JSON.parse(init.body as string) }));

beforeEach(() => {
  server.mockReset();
  vi.stubGlobal("fetch", server);
});
afterEach(() => vi.unstubAllGlobals());

describe("load", () => {
  it("gives what the account holds and who the server took the person to be", async () => {
    server.mockResolvedValueOnce(Response.json({ keptIn: "account", person: TESS, favourites: [saved(1)] }));
    expect(await favouritesAccount.load()).toEqual({ keptIn: "account", person: TESS, value: [saved(1)] });
    expect(sent()).toEqual([{ method: "GET", route: ROUTE, body: undefined }]);
  });

  it("says the browser keeps them on a copy with no database", async () => {
    server.mockResolvedValueOnce(Response.json({ keptIn: "browser" }));
    expect(await favouritesAccount.load()).toEqual({ keptIn: "browser" });
  });

  it("is failed for no answer, a refusal, and an answer of another shape", async () => {
    server.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await favouritesAccount.load()).toBe("failed");
    server.mockResolvedValueOnce(Response.json({ error: "The site didn’t answer. Nothing was changed. Try again." }, { status: 503 }));
    expect(await favouritesAccount.load()).toBe("failed");
    server.mockResolvedValueOnce(Response.json({ keptIn: "account", favourites: [] }));
    expect(await favouritesAccount.load()).toBe("failed");
  });
});

describe("send", () => {
  it("sends the whole row in order, as the person it was read for, and gives the films as saved", async () => {
    server.mockResolvedValueOnce(Response.json({ favourites: [saved(2), saved(1)], notSaved: [] }));
    expect(await favouritesAccount.send(TESS, [saved(1)], [film(2), saved(1)])).toEqual({ ok: true, value: [saved(2), saved(1)] });
    expect(sent()).toEqual([{ method: "PUT", route: ROUTE, body: { films: [2, 1] } }]);
    const [, init] = server.mock.calls[0];
    expect(new Headers(init.headers).get(SIGNED_IN_AS_HEADER)).toBe(TESS);
  });

  it("is sent so that it is finished after the page has gone", async () => {
    server.mockResolvedValueOnce(Response.json({ favourites: [], notSaved: [] }));
    await favouritesAccount.send(TESS, [saved(1)], []);
    expect(server.mock.calls[0][1].keepalive).toBe(true);
  });

  it("sends nothing when a film has no TMDB id", async () => {
    const madeUp: Favourite = { filmId: "orbit", title: "Orbit", inCatalogue: true };
    expect(await favouritesAccount.send(TESS, [], [film(1), madeUp])).toEqual({ ok: false, reason: CANNOT_KEEP_FAVOURITE });
    expect(server).not.toHaveBeenCalled();
  });

  it("says a film was left out, so the row is read again", async () => {
    server.mockResolvedValueOnce(Response.json({ favourites: [saved(1)], notSaved: [{ tmdbId: 2, reason: "film-unavailable" }] }));
    expect(await favouritesAccount.send(TESS, [], [film(1), film(2)])).toEqual({ ok: false, reason: FAVOURITE_DID_NOT_LOAD });
    server.mockResolvedValueOnce(Response.json({ favourites: [saved(1)], notSaved: [{ tmdbId: 2, reason: "film-not-found" }] }));
    expect(await favouritesAccount.send(TESS, [], [film(1), film(2)])).toEqual({ ok: false, reason: FAVOURITE_NOT_FOUND });
  });

  it("gives the server's own line for a refusal, and the plain one for no answer", async () => {
    server.mockResolvedValueOnce(Response.json({ error: "That’s too many in a short time. Try again in 30 seconds." }, { status: 429 }));
    expect(await favouritesAccount.send(TESS, [], [film(1)])).toEqual({ ok: false, reason: "That’s too many in a short time. Try again in 30 seconds." });
    server.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await favouritesAccount.send(TESS, [], [film(1)])).toEqual({ ok: false, reason: NO_ANSWER });
    server.mockResolvedValueOnce(Response.json({ favourites: "none" }));
    expect(await favouritesAccount.send(TESS, [], [film(1)])).toEqual({ ok: false, reason: NO_ANSWER });
  });

  it("says another person is signed in when the server says so, or says nobody is", async () => {
    server.mockResolvedValueOnce(Response.json({ error: SIGNED_IN_AS_SOMEONE_ELSE }, { status: 409 }));
    expect(await favouritesAccount.send(TESS, [], [film(1)])).toEqual({ ok: false, reason: SIGNED_IN_AS_SOMEONE_ELSE, someoneElse: true });
    server.mockResolvedValueOnce(Response.json({ error: "Sign in first." }, { status: 401 }));
    expect(await favouritesAccount.send(TESS, [], [film(1)])).toEqual({ ok: false, reason: "Sign in first.", someoneElse: true });
  });
});
