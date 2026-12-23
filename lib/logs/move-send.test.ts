import { afterEach, describe, expect, it, vi } from "vitest";
import { LOG_BATCH_MAX } from "@/lib/config";
import type { MyLog } from "./mine";
import { sendToAccount } from "./move-send";
import { SIGNED_IN_AS_HEADER, SIGNED_IN_AS_SOMEONE_ELSE } from "./wire";

// Every person, film and log here is made up. The server is a made-up `fetch`.

const TESS = "7f0c3a52-1111-4222-8333-444455556666";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const log = (n: number, more: Partial<MyLog> = {}): MyLog => ({ id: id(n), film: { filmId: `tmdb-${n}`, tmdbId: n, title: `Film ${n}` }, watchedOn: "2026-03-01", rating: 4, text: "", loggedAt: "2025-06-01T10:00:00.000Z", ...more });
const logs = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, at) => log(from + at));

type Request = { person: string | null; add: { id: string }[] };

/** A server that answers each request with what `answer` gives: a status and a body, or "lost" for no answer. */
function serve(answer: (request: Request, nth: number) => { status: number; body?: unknown; headers?: Record<string, string> } | "lost") {
  const requests: Request[] = [];
  vi.stubGlobal("fetch", async (_route: string, init: RequestInit) => {
    const request = { person: new Headers(init.headers).get(SIGNED_IN_AS_HEADER), add: (JSON.parse(String(init.body)) as { add: { id: string }[] }).add };
    requests.push(request);
    const given = answer(request, requests.length);
    if (given === "lost") throw new TypeError("Failed to fetch");
    return new Response(given.body === undefined ? "not json" : JSON.stringify(given.body), { status: given.status, headers: given.headers });
  });
  return requests;
}

/** The server's own answer for a request it saved all of, but for the ids in `notSaved`. */
const saved = (request: Request, notSaved: Record<string, string> = {}) => ({
  status: 200,
  body: {
    saved: request.add.filter((one) => !(one.id in notSaved)).map((one) => log(Number(one.id.slice(-12)))),
    removed: [],
    notSaved: Object.entries(notSaved).flatMap(([one, reason]) => (request.add.some((sent) => sent.id === one) ? [{ id: one, reason }] : [])),
  },
});

afterEach(() => vi.unstubAllGlobals());

describe("sending a browser's logs to the account", () => {
  it("says which logs the account holds now, and sends who they are for", async () => {
    const requests = serve((request) => saved(request));
    const moved = await sendToAccount(TESS, logs(1, 3));

    expect([...moved.saved]).toEqual([id(1), id(2), id(3)]);
    expect(moved.refused.size).toBe(0);
    expect(moved.mayYetSave).toBe(false);
    expect(requests).toHaveLength(1);
    expect(requests[0].person).toBe(TESS);
  });

  it("says why each log it refused was refused", async () => {
    serve((request) => saved(request, { [id(1)]: "not-found", [id(2)]: "film-not-found", [id(3)]: "full", [id(4)]: "too-much-text" }));
    const moved = await sendToAccount(TESS, logs(1, 5));

    expect([...moved.saved]).toEqual([id(5)]);
    expect(Object.fromEntries(moved.refused)).toEqual({ [id(1)]: "elsewhere", [id(2)]: "never", [id(3)]: "not-now", [id(4)]: "not-now" });
    expect(moved.mayYetSave).toBe(false);
  });

  it("never sends a log that breaks a rule of the account's, and says it can never be added", async () => {
    const requests = serve((request) => saved(request));
    const noSuchDay = log(2, { watchedOn: "2026-02-30" });
    const moved = await sendToAccount(TESS, [log(1), noSuchDay]);

    expect(requests[0].add.map((one) => one.id)).toEqual([id(1)]);
    expect(Object.fromEntries(moved.refused)).toEqual({ [id(2)]: "never" });
  });

  it("calls a film that did not load, and a log the answer does not name, neither saved nor refused", async () => {
    serve((request) => {
      const answer = saved(request, { [id(1)]: "film-unavailable" });
      answer.body.saved = answer.body.saved.filter((one) => one.id !== id(2));
      return answer;
    });
    const moved = await sendToAccount(TESS, logs(1, 3));

    expect([...moved.saved]).toEqual([id(3)]);
    expect(moved.refused.size).toBe(0);
    expect(moved.mayYetSave).toBe(true);
  });

  it("stops at a request that gets no answer: what was saved before it is said, and the rest may yet be saved", async () => {
    const requests = serve((request, nth) => (nth === 2 ? "lost" : saved(request)));
    const moved = await sendToAccount(TESS, logs(1, LOG_BATCH_MAX * 3));

    expect(requests).toHaveLength(2);
    expect(moved.saved.size).toBe(LOG_BATCH_MAX);
    expect(moved.refused.size).toBe(0);
    expect(moved.mayYetSave).toBe(true);
  });

  it("takes a pause the server asks for, a timeout and a failure as “may yet be saved”, never as refused", async () => {
    for (const status of [429, 408, 500, 503]) {
      const requests = serve(() => ({ status, body: { error: "Slow down." }, headers: { "Retry-After": "30" } }));
      const moved = await sendToAccount(TESS, logs(1, LOG_BATCH_MAX + 1));

      expect(moved.mayYetSave, String(status)).toBe(true);
      expect(moved.refused.size, String(status)).toBe(0);
      expect(moved.saved.size).toBe(0);
      expect(requests).toHaveLength(1);
      vi.unstubAllGlobals();
    }
    // And a pause that answers with something that is not JSON.
    serve(() => ({ status: 429 }));
    expect((await sendToAccount(TESS, [log(1)])).mayYetSave).toBe(true);
  });

  it("takes any other refusal of a request as “not now” for its logs, and still sends the next request", async () => {
    const requests = serve((request, nth) => (nth === 1 ? { status: 400, body: { error: "Check what you sent." } } : saved(request)));
    const moved = await sendToAccount(TESS, logs(1, LOG_BATCH_MAX + 2));

    expect(requests).toHaveLength(2);
    expect(moved.refused.size).toBe(LOG_BATCH_MAX);
    expect(new Set(moved.refused.values())).toEqual(new Set(["not-now"]));
    expect(moved.saved.size).toBe(2);
    expect(moved.mayYetSave).toBe(false);
  });

  it("stops, and says so, when the person is not the one signed in any more", async () => {
    for (const refusal of [{ status: 401, body: { error: "Sign in first." } }, { status: 409, body: { error: SIGNED_IN_AS_SOMEONE_ELSE } }]) {
      const requests = serve(() => refusal);
      const moved = await sendToAccount(TESS, logs(1, LOG_BATCH_MAX + 1));
      expect(moved.someoneElse).toBe(true);
      expect(moved.saved.size + moved.refused.size).toBe(0);
      expect(requests).toHaveLength(1);
      vi.unstubAllGlobals();
    }
  });

  it("takes an answer that is not one as “may yet be saved”", async () => {
    serve(() => ({ status: 200, body: { hello: "there" } }));
    const moved = await sendToAccount(TESS, [log(1)]);
    expect(moved.saved.size).toBe(0);
    expect(moved.mayYetSave).toBe(true);
  });
});
