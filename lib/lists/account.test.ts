import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SIGNED_IN_AS_HEADER, SIGNED_IN_AS_SOMEONE_ELSE } from "@/lib/api/signed-in-as";
import { KEEPALIVE_BODY_MAX_BYTES, LIST_FILMS_MAX, LIST_NOTE_MAX_CHARS, LIST_SAVE_TRIES, LOG_SAVE_RETRY_WAIT_MS } from "@/lib/config";
import { filmsDidNotLoad, filmsNotFound, LIST_NOT_SAVED, listsKeeper, NO_ANSWER } from "./account";
import { listChangesBetween, type ListChanges } from "./changes";
import type { FilmList, ListEntry } from "./model";
import { changeListSchema, listFilmsSchema, newListSchema } from "./wire";

// Every person, film and list here is made up. The server is a made-up `fetch`.
const TESS = "7f0c3a52-1111-4222-8333-444455556666";
const MARA = "7f0c3a52-1111-4222-8333-444455557777";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const NOW = "2026-12-22T10:00:00.000Z";
const ROUTE = "/api/v1/me/lists";

const entry = (tmdbId: number, note = ""): ListEntry => ({
  film: { filmId: `tmdb-${tmdbId}`, title: `Film ${tmdbId}`, inCatalogue: true, tmdbId },
  note,
  addedAt: NOW,
});
const list = (n: number, entries: ListEntry[] = [], more: Partial<FilmList> = {}): FilmList => ({
  id: id(n),
  name: `List ${n}`,
  description: "",
  ranked: false,
  createdAt: NOW,
  updatedAt: NOW,
  entries,
  ...more,
});
/** A list as the routes answer with it. */
const row = (saved: FilmList) => ({ ...saved, onlyMe: true });

const server = vi.fn<(route: string, init: RequestInit) => Promise<Response>>();
const waits: number[] = [];
const keeper = listsKeeper(async (ms) => void waits.push(ms));

const changes = (more: Partial<ListChanges>): ListChanges => ({ made: [], removed: [], changed: [], ...more });
const sent = () => server.mock.calls.map(([route, init]) => `${init.method} ${route}`);
const sentBody = (call: number) => JSON.parse(server.mock.calls[call][1].body as string);
const sentAs = (call: number) => (server.mock.calls[call][1].headers as Record<string, string>)[SIGNED_IN_AS_HEADER];

beforeEach(() => {
  server.mockReset();
  waits.length = 0;
  vi.stubGlobal("fetch", server);
});

afterEach(() => vi.unstubAllGlobals());

describe("reading the account", () => {
  it("reads every page, puts the lists newest made first, and leaves out who can read them", async () => {
    const old = list(1, [entry(5, "The ending")], { createdAt: "2026-01-01T10:00:00.000Z" });
    const newer = list(2, [], { createdAt: "2026-06-01T10:00:00.000Z" });
    const newest = list(3);
    server
      .mockResolvedValueOnce(Response.json({ keptIn: "account", person: TESS, lists: [row(old), row(newer)], next: id(2) }))
      .mockResolvedValueOnce(Response.json({ keptIn: "account", person: TESS, lists: [row(newest)], next: null }));

    expect(await keeper.load()).toEqual({ keptIn: "account", person: TESS, lists: [newest, newer, old] });
    expect(server.mock.calls.map(([route]) => route)).toEqual([ROUTE, `${ROUTE}?after=${id(2)}`]);
  });

  it("says the browser keeps the lists on a copy with no database", async () => {
    server.mockResolvedValueOnce(Response.json({ keptIn: "browser" }));
    expect(await keeper.load()).toEqual({ keptIn: "browser" });
  });

  it("fails, and never reads as no lists, when there is no answer, a refusal, or an answer of another shape", async () => {
    server.mockRejectedValueOnce(new Error("offline"));
    expect(await keeper.load()).toBe("failed");
    server.mockResolvedValueOnce(Response.json({ error: "Sign in first." }, { status: 401 }));
    expect(await keeper.load()).toBe("failed");
    server.mockResolvedValueOnce(Response.json({ keptIn: "account", lists: [] }));
    expect(await keeper.load()).toBe("failed");
  });

  it("fails when another person signed in between two pages, and when the server gives the same page again", async () => {
    server
      .mockResolvedValueOnce(Response.json({ keptIn: "account", person: TESS, lists: [row(list(1))], next: id(1) }))
      .mockResolvedValueOnce(Response.json({ keptIn: "account", person: MARA, lists: [row(list(2))], next: null }));
    expect(await keeper.load()).toBe("failed");

    server.mockReset();
    server.mockImplementation(async () => Response.json({ keptIn: "account", person: TESS, lists: [row(list(1))], next: id(1) }));
    expect(await keeper.load()).toBe("failed");
    expect(server).toHaveBeenCalledTimes(2);
  });
});

describe("sending changes", () => {
  it("makes a list and then gives it its films, with bodies the routes accept and the person it was read for", async () => {
    const made = list(1, [entry(5, "The ending"), entry(6)], { description: "Late ones", ranked: true });
    server
      .mockResolvedValueOnce(Response.json({ list: row({ ...made, entries: [] }) }, { status: 201 }))
      .mockResolvedValueOnce(Response.json({ list: row(made), notSaved: [] }));

    const outcome = await keeper.send(TESS, changes({ made: [made] }));

    expect(sent()).toEqual([`POST ${ROUTE}`, `PUT ${ROUTE}/${id(1)}/films`]);
    expect(sentBody(0)).toEqual({ id: id(1), name: "List 1", description: "Late ones", ranked: true, createdAt: NOW });
    expect(newListSchema.safeParse(sentBody(0)).success).toBe(true);
    expect(sentBody(1)).toEqual({ films: [{ tmdbId: 5, note: "The ending", addedAt: NOW }, { tmdbId: 6, note: "", addedAt: NOW }] });
    expect(listFilmsSchema.safeParse(sentBody(1)).success).toBe(true);
    expect([sentAs(0), sentAs(1)]).toEqual([TESS, TESS]);
    expect(outcome).toEqual({ ok: true, saved: new Map([[id(1), made]]) });
  });

  it("sends changed details as a PATCH of only what differs, and changed films as one PUT", async () => {
    const before = [list(1, [entry(5), entry(6)])];
    const after = [list(1, [entry(6), entry(5)], { name: "Night films" })];
    server
      .mockResolvedValueOnce(Response.json({ list: row({ ...after[0], entries: before[0].entries }) }))
      .mockResolvedValueOnce(Response.json({ list: row(after[0]), notSaved: [] }));

    const outcome = await keeper.send(TESS, listChangesBetween(before, after));

    expect(sent()).toEqual([`PATCH ${ROUTE}/${id(1)}`, `PUT ${ROUTE}/${id(1)}/films`]);
    expect(sentBody(0)).toEqual({ name: "Night films" });
    expect(changeListSchema.safeParse(sentBody(0)).success).toBe(true);
    expect(sentBody(1).films.map((film: { tmdbId: number }) => film.tmdbId)).toEqual([6, 5]);
    expect(outcome).toEqual({ ok: true, saved: new Map([[id(1), after[0]]]) });
  });

  it("sends every write so the browser finishes it after the page has gone, and reads the ordinary way", async () => {
    const made = list(2, [entry(5)]);
    server
      .mockResolvedValueOnce(Response.json({ keptIn: "account", person: TESS, lists: [], next: null }))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json({ list: row({ ...made, entries: [] }) }, { status: 201 }))
      .mockResolvedValueOnce(Response.json({ list: row(made), notSaved: [] }))
      .mockResolvedValueOnce(Response.json({ list: row({ ...made, name: "Renamed" }) }));

    await keeper.load();
    await keeper.send(TESS, changes({ made: [made], removed: [id(1)] }));
    await keeper.send(TESS, listChangesBetween([made], [{ ...made, name: "Renamed" }]));

    expect(sent()).toEqual([`GET ${ROUTE}`, `DELETE ${ROUTE}/${id(1)}`, `POST ${ROUTE}`, `PUT ${ROUTE}/${id(2)}/films`, `PATCH ${ROUTE}/${id(2)}`]);
    expect(server.mock.calls.map(([, init]) => init.keepalive === true)).toEqual([false, true, true, true, true]);
  });

  it("sends a list too long for that the ordinary way, because a browser would refuse to send it at all", async () => {
    // The longest list there can be, every film with the longest note, in letters that take two bytes each.
    const long = list(1, Array.from({ length: LIST_FILMS_MAX }, (_, n) => entry(1000 + n, "é".repeat(LIST_NOTE_MAX_CHARS))));
    server.mockResolvedValueOnce(Response.json({ list: row(long), notSaved: [] }));

    const outcome = await keeper.send(TESS, listChangesBetween([list(1)], [long]));

    expect(outcome.ok).toBe(true);
    const [, init] = server.mock.calls[0];
    expect(new TextEncoder().encode(init.body as string).length).toBeGreaterThan(KEEPALIVE_BODY_MAX_BYTES);
    expect(init.keepalive).toBeUndefined();
  });

  it("deletes first, and a list that is not there is done", async () => {
    const made = list(2);
    server
      .mockResolvedValueOnce(Response.json({ error: "That list wasn’t found." }, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ list: row(made) }, { status: 201 }));

    const outcome = await keeper.send(TESS, changes({ made: [made], removed: [id(1), "noir"] }));

    // "noir" is not an id an account could hold, so nothing is asked about it.
    expect(sent()).toEqual([`DELETE ${ROUTE}/${id(1)}`, `POST ${ROUTE}`]);
    expect(outcome.ok).toBe(true);
  });

  it("stops at a refusal with the server's own line, and sends nothing after it", async () => {
    const full = "You have as many lists as an account holds. Delete one first.";
    server.mockResolvedValueOnce(Response.json({ error: full }, { status: 409 }));

    expect(await keeper.send(TESS, changes({ made: [list(1), list(2)] }))).toEqual({ ok: false, reason: full, sentSome: false });
    expect(server).toHaveBeenCalledTimes(1);
  });

  it("says so when another person is signed in now, and when nobody is", async () => {
    server.mockResolvedValueOnce(Response.json({ error: SIGNED_IN_AS_SOMEONE_ELSE }, { status: 409 }));
    expect(await keeper.send(TESS, changes({ removed: [id(1)] }))).toMatchObject({ ok: false, someoneElse: true });
    server.mockResolvedValueOnce(Response.json({ error: "Sign in first." }, { status: 401 }));
    expect(await keeper.send(TESS, changes({ removed: [id(1)] }))).toMatchObject({ ok: false, someoneElse: true });
  });

  it(`sends a change with no answer again, ${LIST_SAVE_TRIES} times in all, and then says it may not be saved`, async () => {
    server.mockRejectedValue(new Error("offline"));
    expect(await keeper.send(TESS, changes({ removed: [id(1)] }))).toEqual({ ok: false, reason: NO_ANSWER, sentSome: false });
    expect(server).toHaveBeenCalledTimes(LIST_SAVE_TRIES);
    expect(waits).toEqual(Array(LIST_SAVE_TRIES - 1).fill(LOG_SAVE_RETRY_WAIT_MS));
  });

  it("sends again after a server that failed, and is saved by the try that works", async () => {
    const made = list(1);
    server
      .mockResolvedValueOnce(Response.json({ error: "The site didn’t answer. Nothing was changed. Try again." }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ list: row(made) }, { status: 200 }));
    expect(await keeper.send(TESS, changes({ made: [made] }))).toEqual({ ok: true, saved: new Map([[id(1), made]]) });
  });

  it("waits out a short pause the server asks for, and gives the server's line for a long one", async () => {
    const tooMany = "That’s too many in a short time. Try again in 2 minutes.";
    server
      .mockResolvedValueOnce(Response.json({ error: tooMany }, { status: 429, headers: { "Retry-After": "2" } }))
      .mockResolvedValueOnce(Response.json({ removed: id(1) }));
    expect((await keeper.send(TESS, changes({ removed: [id(1)] }))).ok).toBe(true);
    expect(waits).toEqual([2000]);

    server.mockResolvedValueOnce(Response.json({ error: tooMany }, { status: 429, headers: { "Retry-After": "120" } }));
    expect(await keeper.send(TESS, changes({ removed: [id(1)] }))).toEqual({ ok: false, reason: tooMany, sentSome: false });
  });

  it("sends a list's films again while some did not load, and each try may find more", async () => {
    const films = [entry(5), entry(6)];
    const change = changes({ changed: [{ id: id(1), details: null, films: films.map((one) => ({ tmdbId: one.film.tmdbId!, note: "", addedAt: NOW })) }] });
    server
      .mockResolvedValueOnce(Response.json({ list: row(list(1, [films[0]])), notSaved: [{ tmdbId: 6, reason: "film-unavailable" }] }))
      .mockResolvedValueOnce(Response.json({ list: row(list(1, films)), notSaved: [] }));

    expect(await keeper.send(TESS, change)).toEqual({ ok: true, saved: new Map([[id(1), list(1, films)]]) });
    expect(server).toHaveBeenCalledTimes(2);
    expect(sentBody(1)).toEqual(sentBody(0));
  });

  it("goes on to the lists after one whose film was left out, and says how many films were at the end", async () => {
    const first = list(1, [entry(5), entry(6)]);
    const second = list(2, [entry(7)]);
    server.mockImplementation(async (route, init) => {
      if (init.method === "POST") return Response.json({ list: row({ ...list(Number(JSON.parse(init.body as string).id.slice(-1))), entries: [] }) }, { status: 201 });
      if (route.includes(id(1))) return Response.json({ list: row(list(1, [entry(5)])), notSaved: [{ tmdbId: 6, reason: "film-not-found" }] });
      return Response.json({ list: row(second), notSaved: [] });
    });

    expect(await keeper.send(TESS, changes({ made: [first, second] }))).toEqual({ ok: false, reason: filmsNotFound(1), sentSome: true });
    // A film TMDB does not have is not sent again. The second list was still made and filled.
    expect(sent()).toEqual([`POST ${ROUTE}`, `PUT ${ROUTE}/${id(1)}/films`, `POST ${ROUTE}`, `PUT ${ROUTE}/${id(2)}/films`]);
  });

  it(`gives up on films that still did not load after ${LIST_SAVE_TRIES} tries`, async () => {
    const change = changes({ changed: [{ id: id(1), details: null, films: [{ tmdbId: 6, note: "", addedAt: NOW }] }] });
    server.mockImplementation(async () => Response.json({ list: row(list(1)), notSaved: [{ tmdbId: 6, reason: "film-unavailable" }] }));
    expect(await keeper.send(TESS, change)).toEqual({ ok: false, reason: filmsDidNotLoad(1), sentSome: true });
    expect(server).toHaveBeenCalledTimes(LIST_SAVE_TRIES);
  });

  it("does not send a list whose id an account cannot hold", async () => {
    expect(await keeper.send(TESS, changes({ made: [{ ...list(1), id: "noir" }] }))).toEqual({ ok: false, reason: LIST_NOT_SAVED, sentSome: false });
    expect(server).not.toHaveBeenCalled();
  });

  it("leaves out a moment the server would refuse, so its own clock is used", async () => {
    const made = list(1, [], { createdAt: "0001-01-01T00:00:00.000Z" });
    server.mockResolvedValueOnce(Response.json({ list: row(made) }, { status: 201 }));
    await keeper.send(TESS, changes({ made: [made] }));
    expect(sentBody(0)).toEqual({ id: id(1), name: "List 1", description: "", ranked: false });
  });
});
