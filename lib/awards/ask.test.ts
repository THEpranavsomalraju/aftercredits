import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WIKIMEDIA_ANSWER_MAX_CHARS, WIKIMEDIA_QUIET_MS } from "@/lib/config";
import { askWikimedia, quietMs, resetWikimediaForTests } from "./ask";

const options = { headers: { "User-Agent": "test" }, timeoutMs: 1000 };

beforeEach(() => {
  resetWikimediaForTests();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("quietMs", () => {
  it("waits as long as Wikimedia says, and never less than our own minimum", () => {
    const longer = WIKIMEDIA_QUIET_MS / 1000 + 30;
    expect(quietMs(String(longer))).toBe(longer * 1000);
    expect(quietMs("1")).toBe(WIKIMEDIA_QUIET_MS);
  });

  it("waits our minimum when Wikimedia does not say, or says something that is not a number of seconds", () => {
    for (const said of [null, "", "soon", "-5", "Wed, 21 Oct 2026 07:28:00 GMT"]) {
      expect(quietMs(said), String(said)).toBe(WIKIMEDIA_QUIET_MS);
    }
  });
});

describe("askWikimedia", () => {
  it("gives the text of the answer, and sends our headers", async () => {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response("hello"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(askWikimedia("https://example.org/a", options)).resolves.toBe("hello");
    expect(fetchMock.mock.calls[0][0]).toBe("https://example.org/a");
    expect(fetchMock.mock.calls[0][1].headers).toEqual({ "User-Agent": "test" });
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });

  it("never makes two requests at once", async () => {
    let open = 0;
    let mostOpen = 0;
    const finish: (() => void)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        open++;
        mostOpen = Math.max(mostOpen, open);
        await new Promise<void>((done) => finish.push(done));
        open--;
        return new Response("ok");
      }),
    );

    const all = Promise.all(["a", "b", "c"].map((name) => askWikimedia(`https://example.org/${name}`, options)));
    for (let turn = 0; turn < 3; turn++) {
      await vi.waitFor(() => expect(finish.length).toBe(turn + 1));
      finish[turn]();
    }
    await expect(all).resolves.toEqual(["ok", "ok", "ok"]);
    expect(mostOpen).toBe(1);
  });

  it("goes on to the next request after one fails", async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error("network down")).mockResolvedValueOnce(new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);

    const first = askWikimedia("https://example.org/a", options);
    const second = askWikimedia("https://example.org/b", options);
    await expect(first).rejects.toThrow("network down");
    await expect(second).resolves.toBe("ok");
  });

  it("throws when Wikimedia says no", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("missing", { status: 404 })));
    await expect(askWikimedia("https://example.org/a", options)).rejects.toThrow("404");
  });

  it("throws when the answer is too long to read", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("x".repeat(WIKIMEDIA_ANSWER_MAX_CHARS + 1))));
    await expect(askWikimedia("https://example.org/a", options)).rejects.toThrow("too long");
  });

  for (const status of [429, 503]) {
    it(`asks for nothing more for a while after a ${status}, then asks again`, async () => {
      const waitSeconds = WIKIMEDIA_QUIET_MS / 1000 + 60;
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response("slow down", { status, headers: { "Retry-After": String(waitSeconds) } }))
        .mockResolvedValue(new Response("ok"));
      vi.stubGlobal("fetch", fetchMock);

      await expect(askWikimedia("https://example.org/a", options)).rejects.toThrow(String(status));
      await expect(askWikimedia("https://example.org/b", options)).rejects.toThrow("asked us to wait");
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Still inside the wait Wikimedia asked for, which is longer than our own minimum.
      vi.advanceTimersByTime(WIKIMEDIA_QUIET_MS + 1000);
      await expect(askWikimedia("https://example.org/c", options)).rejects.toThrow("asked us to wait");
      expect(fetchMock).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(60_000);
      await expect(askWikimedia("https://example.org/d", options)).resolves.toBe("ok");
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  }
});
