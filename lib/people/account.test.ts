import { afterEach, describe, expect, it, vi } from "vitest";
import { FOLLOW_NO_ANSWER, sendFollow } from "./account";

const TESS = "11111111-1111-4111-8111-111111111111";

/** A made-up server that gives one answer, and keeps what it was asked. */
function server(answer: () => Response | Promise<Response>) {
  const asked: { address: string; method?: string; headers: Record<string, string> }[] = [];
  vi.stubGlobal("fetch", async (address: string, init?: RequestInit) => {
    asked.push({ address, method: init?.method, headers: init?.headers as Record<string, string> });
    return answer();
  });
  return asked;
}

afterEach(() => vi.unstubAllGlobals());

describe("sendFollow", () => {
  it("follows with a PUT that says whose page this is, and sends no body", async () => {
    const asked = server(() => Response.json({ followed: { username: "mara_k" } }, { status: 201 }));
    expect(await sendFollow(TESS, "mara_k", true)).toEqual({ ok: true });
    expect(asked).toEqual([{ address: "/api/v1/people/mara_k/follow", method: "PUT", headers: { "X-Signed-In-As": TESS } }]);
  });

  it("asks the browser to finish sending a follow or an unfollow after the page has gone", async () => {
    const sent: (RequestInit | undefined)[] = [];
    vi.stubGlobal("fetch", async (_address: string, init?: RequestInit) => {
      sent.push(init);
      return Response.json({});
    });
    await sendFollow(TESS, "mara_k", true);
    await sendFollow(TESS, "mara_k", false);
    expect(sent.map((init) => init?.keepalive)).toEqual([true, true]);
    expect(sent.map((init) => init?.body)).toEqual([undefined, undefined]);
  });

  it("unfollows with a DELETE", async () => {
    const asked = server(() => Response.json({ unfollowed: "mara_k" }));
    expect(await sendFollow(TESS, "mara_k", false)).toEqual({ ok: true });
    expect(asked[0]).toMatchObject({ address: "/api/v1/people/mara_k/follow", method: "DELETE" });
  });

  it("counts a follow that was there already as saved", async () => {
    server(() => Response.json({ followed: { username: "mara_k" } }, { status: 200 }));
    expect(await sendFollow(TESS, "mara_k", true)).toEqual({ ok: true });
  });

  it("counts an unfollow of someone not followed any more as done", async () => {
    server(() => Response.json({ error: "That person wasn’t found." }, { status: 404 }));
    expect(await sendFollow(TESS, "mara_k", false)).toEqual({ ok: true });
  });

  it("gives the server's own line when a follow is refused", async () => {
    for (const [status, error] of [
      [404, "That person wasn’t found."],
      [400, "You can’t follow yourself."],
      [409, "You follow as many people as an account can. Unfollow someone first."],
      [409, "You’re signed in as someone else in this browser now. Reload the page."],
      [401, "Sign in first."],
      [503, "The site didn’t answer. Nothing was changed. Try again."],
    ] as const) {
      server(() => Response.json({ error }, { status }));
      expect(await sendFollow(TESS, "mara_k", true)).toEqual({ ok: false, reason: error });
    }
  });

  it("gives the server's line when an unfollow is refused for any reason but not found", async () => {
    server(() => Response.json({ error: "Sign in first." }, { status: 401 }));
    expect(await sendFollow(TESS, "mara_k", false)).toEqual({ ok: false, reason: "Sign in first." });
  });

  it("never throws: a lost connection, and an answer that is not ours, are no answer", async () => {
    server(() => {
      throw new TypeError("Failed to fetch");
    });
    expect(await sendFollow(TESS, "mara_k", true)).toEqual({ ok: false, reason: FOLLOW_NO_ANSWER });

    server(() => new Response("<html>Bad gateway</html>", { status: 502 }));
    expect(await sendFollow(TESS, "mara_k", true)).toEqual({ ok: false, reason: FOLLOW_NO_ANSWER });

    server(() => Response.json({ error: 42 }, { status: 500 }));
    expect(await sendFollow(TESS, "mara_k", false)).toEqual({ ok: false, reason: FOLLOW_NO_ANSWER });
  });

  it("keeps a name with odd characters inside its own part of the address", async () => {
    const asked = server(() => Response.json({ error: "That person wasn’t found." }, { status: 404 }));
    await sendFollow(TESS, "../../me/profile?x=1", true);
    expect(asked[0].address).toBe("/api/v1/people/..%2F..%2Fme%2Fprofile%3Fx%3D1/follow");
  });
});
