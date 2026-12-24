import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NO_ANSWER } from "@/lib/api/ask";
import { SIGNED_IN_AS_HEADER, SIGNED_IN_AS_SOMEONE_ELSE } from "@/lib/api/signed-in-as";
import { BILL_DID_NOT_LOAD, BILL_NOT_FOUND, billsAccount, CANNOT_KEEP_BILL, sameBillsKept } from "./account";
import { fillDetails } from "./details";
import type { DoubleBill, PairedFilm } from "./model";

// The browser's side of the double bills routes, with a made-up server. Every film is made up.

const TESS = "11111111-1111-4111-8111-111111111111";
const ROUTE = "/api/v1/me/double-bills";
const ONE = "aaaaaaaa-0000-4000-8000-000000000001";
const TWO = "aaaaaaaa-0000-4000-8000-000000000002";
const MADE = "2026-12-01T10:00:00.000Z";

const film = (n: number, extra: Partial<PairedFilm> = {}): PairedFilm => ({ filmId: `tmdb-${n}`, tmdbId: n, title: `Film ${n}`, inCatalogue: true, ...extra });
const bill = (id: string, first: number, second: number, line = "Two rooms nobody leaves."): DoubleBill => ({ id, first: film(first), second: film(second), line, createdAt: MADE });
/** The same bill as the server saved it: its films have the year, which only a film's row knows. */
const saved = (id: string, first: number, second: number, line = "Two rooms nobody leaves."): DoubleBill => ({
  id,
  first: film(first, { year: 1979 }),
  second: film(second, { year: 1979 }),
  line,
  createdAt: MADE,
});

const server = vi.fn<(route: string, init: RequestInit) => Promise<Response>>();
/** What was sent, as a test reads it. */
const sent = () => server.mock.calls.map(([route, init]) => ({ method: init.method, route, body: init.body === undefined ? undefined : JSON.parse(init.body as string) }));

beforeEach(() => {
  server.mockReset();
  vi.stubGlobal("fetch", server);
});
afterEach(() => vi.unstubAllGlobals());

describe("sameBillsKept", () => {
  it("is true when only what a film is known by, or its details, differ", () => {
    const filled = { ...bill(ONE, 1, 2), first: film(1, { director: "Ana Reyes", runtime: 100, detailsChecked: true }) };
    expect(sameBillsKept([saved(ONE, 1, 2)], [filled])).toBe(true);
    expect(sameBillsKept([], [])).toBe(true);
  });

  it("is false for a new line, a bill turned around, a new order, and one more or fewer", () => {
    expect(sameBillsKept([bill(ONE, 1, 2)], [bill(ONE, 1, 2, "Another line.")])).toBe(false);
    expect(sameBillsKept([bill(ONE, 1, 2)], [bill(ONE, 2, 1)])).toBe(false);
    expect(sameBillsKept([bill(ONE, 1, 2), bill(TWO, 3, 4)], [bill(TWO, 3, 4), bill(ONE, 1, 2)])).toBe(false);
    expect(sameBillsKept([bill(ONE, 1, 2)], [])).toBe(false);
  });
});

describe("load", () => {
  it("gives what the account holds and who the server took the person to be", async () => {
    server.mockResolvedValueOnce(Response.json({ keptIn: "account", person: TESS, bills: [saved(ONE, 1, 2)] }));
    expect(await billsAccount().load()).toEqual({ keptIn: "account", person: TESS, value: [saved(ONE, 1, 2)] });
    expect(sent()).toEqual([{ method: "GET", route: ROUTE, body: undefined }]);
  });

  it("says the browser keeps them on a copy with no database", async () => {
    server.mockResolvedValueOnce(Response.json({ keptIn: "browser" }));
    expect(await billsAccount().load()).toEqual({ keptIn: "browser" });
  });

  it("is failed for no answer, a refusal, and an answer of another shape", async () => {
    server.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await billsAccount().load()).toBe("failed");
    server.mockResolvedValueOnce(Response.json({ error: "The site didn’t answer. Nothing was changed. Try again." }, { status: 503 }));
    expect(await billsAccount().load()).toBe("failed");
    server.mockResolvedValueOnce(Response.json({ keptIn: "account", person: TESS, bills: [{ id: ONE }] }));
    expect(await billsAccount().load()).toBe("failed");
  });
});

describe("send", () => {
  it("sends every bill in order, each film by its TMDB id, as the person they were read for, and gives them as saved", async () => {
    server.mockResolvedValueOnce(Response.json({ bills: [saved(TWO, 3, 4), saved(ONE, 1, 2)], notSaved: [] }));
    expect(await billsAccount().send(TESS, [saved(ONE, 1, 2)], [bill(TWO, 3, 4), saved(ONE, 1, 2)])).toEqual({ ok: true, value: [saved(TWO, 3, 4), saved(ONE, 1, 2)] });
    expect(sent()).toEqual([
      {
        method: "PUT",
        route: ROUTE,
        body: {
          bills: [
            { id: TWO, first: 3, second: 4, line: "Two rooms nobody leaves.", createdAt: MADE },
            { id: ONE, first: 1, second: 2, line: "Two rooms nobody leaves.", createdAt: MADE },
          ],
        },
      },
    ]);
    const [, init] = server.mock.calls[0];
    expect(new Headers(init.headers).get(SIGNED_IN_AS_HEADER)).toBe(TESS);
    // Finished by the browser after the page has gone.
    expect(init.keepalive).toBe(true);
  });

  it("sends nothing when only a film's director and running time were filled in, and keeps them on what the account gives later", async () => {
    const account = billsAccount();
    const before = [saved(ONE, 1, 2)];
    const filled = fillDetails(before, [1, 2], { films: [{ tmdbId: 1, director: "Ana Reyes", runtime: 100 }, { tmdbId: 2, director: "", runtime: 0 }], unavailable: [] });
    expect(await account.send(TESS, before, filled)).toEqual({ ok: true, value: filled });
    expect(server).not.toHaveBeenCalled();

    // The next save answers with the films as their rows have them: no director, no running time.
    server.mockResolvedValueOnce(Response.json({ bills: [saved(ONE, 2, 1)], notSaved: [] }));
    const turned = await account.send(TESS, filled, [{ ...filled[0], first: filled[0].second, second: filled[0].first }]);
    expect(turned).toEqual({
      ok: true,
      value: [{ ...saved(ONE, 2, 1), first: film(2, { year: 1979, detailsChecked: true }), second: film(1, { year: 1979, director: "Ana Reyes", runtime: 100, detailsChecked: true }) }],
    });
    // And so does a read, when another tab saved.
    server.mockResolvedValueOnce(Response.json({ keptIn: "account", person: TESS, bills: [saved(ONE, 2, 1)] }));
    expect(await account.load()).toMatchObject({ value: [{ second: { director: "Ana Reyes", runtime: 100, detailsChecked: true } }] });
  });

  it("keeps the director the account names over one found earlier", async () => {
    const account = billsAccount();
    await account.send(TESS, [saved(ONE, 1, 2)], [{ ...saved(ONE, 1, 2), first: film(1, { year: 1979, director: "Found Earlier", detailsChecked: true }) }]);
    server.mockResolvedValueOnce(Response.json({ keptIn: "account", person: TESS, bills: [{ ...saved(ONE, 1, 2), first: film(1, { year: 1979, director: "Ana Reyes" }) }] }));
    expect(await account.load()).toMatchObject({ value: [{ first: { director: "Ana Reyes" } }] });
  });

  it("sends nothing when a film has no TMDB id, or a bill's id is not one an account keeps", async () => {
    const madeUp: DoubleBill = { ...bill(ONE, 1, 2), second: { filmId: "orbit", title: "Orbit", inCatalogue: true } };
    expect(await billsAccount().send(TESS, [], [madeUp])).toEqual({ ok: false, reason: CANNOT_KEEP_BILL });
    expect(await billsAccount().send(TESS, [], [bill("night-one", 1, 2)])).toEqual({ ok: false, reason: CANNOT_KEEP_BILL });
    expect(server).not.toHaveBeenCalled();
  });

  it("says a bill was left out, so the bills are read again", async () => {
    server.mockResolvedValueOnce(Response.json({ bills: [], notSaved: [{ id: ONE, reason: "film-unavailable" }] }));
    expect(await billsAccount().send(TESS, [], [bill(ONE, 1, 2)])).toEqual({ ok: false, reason: BILL_DID_NOT_LOAD });
    server.mockResolvedValueOnce(Response.json({ bills: [], notSaved: [{ id: ONE, reason: "film-not-found" }] }));
    expect(await billsAccount().send(TESS, [], [bill(ONE, 1, 2)])).toEqual({ ok: false, reason: BILL_NOT_FOUND });
  });

  it("gives the server's own line for a refusal, the plain one for no answer, and says when another person is signed in", async () => {
    server.mockResolvedValueOnce(Response.json({ error: "Say what links the two films." }, { status: 400 }));
    expect(await billsAccount().send(TESS, [], [bill(ONE, 1, 2)])).toEqual({ ok: false, reason: "Say what links the two films." });
    server.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await billsAccount().send(TESS, [], [bill(ONE, 1, 2)])).toEqual({ ok: false, reason: NO_ANSWER });
    server.mockResolvedValueOnce(Response.json({ error: SIGNED_IN_AS_SOMEONE_ELSE }, { status: 409 }));
    expect(await billsAccount().send(TESS, [], [bill(ONE, 1, 2)])).toEqual({ ok: false, reason: SIGNED_IN_AS_SOMEONE_ELSE, someoneElse: true });
  });
});
