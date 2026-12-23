import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProfileAnswer } from "./details";
import { createMyProfile } from "./my-profile";
import { PROFILE_KEY } from "./store";
import { USERNAME_REASONS } from "./username";

const noExtras = { link: "", pronouns: "", showCounts: true };
const mara = { username: "mara", displayName: "Mara Okafor", about: "Slow films, long takes.", ...noExtras };
const tess = { username: "tess", displayName: "Tess Lindqvist", about: "", ...noExtras };

/** Stands in for the browser's storage, holding what was kept before the page opened. */
function browser(kept: Record<string, string> = {}) {
  const items = new Map(Object.entries(kept));
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  });
  vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {} });
  return items;
}

const server = vi.fn<(route: string, init: RequestInit) => Promise<Response>>();
const answers = (answer: ProfileAnswer) => server.mockResolvedValueOnce(Response.json(answer));
const refuses = (status: number, error: string) => server.mockResolvedValueOnce(Response.json({ error }, { status }));

/** The profile as a screen sees it, once the first answer is in. */
async function open(hasSignIn = true) {
  const profile = createMyProfile(undefined, hasSignIn);
  const onChange = vi.fn();
  const stop = profile.subscribe(onChange);
  await vi.waitFor(() => expect(profile.read().status).not.toBe("loading"));
  return { profile, onChange, stop };
}

beforeEach(() => {
  browser();
  server.mockReset();
  vi.stubGlobal("fetch", server);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a profile kept in the account", () => {
  it("is loading, then what the server says", async () => {
    answers({ keptIn: "account", profile: mara });
    const profile = createMyProfile(undefined, true);
    expect(profile.read()).toEqual({ status: "loading" });
    profile.subscribe(() => {});
    await vi.waitFor(() => expect(profile.read()).toEqual({ status: "ready", keptIn: "account", details: mara }));
  });

  it("is saved on the server, and shown as the server saved it", async () => {
    answers({ keptIn: "account", profile: null });
    const { profile } = await open();
    answers({ keptIn: "account", profile: mara });
    expect(await profile.save({ ...mara, username: " Mara " })).toEqual({ ok: true, details: mara });
    expect(server).toHaveBeenLastCalledWith("/api/v1/me/profile", expect.objectContaining({ method: "PUT", body: JSON.stringify(mara) }));
    expect(profile.read()).toMatchObject({ details: mara });
  });

  it("does not change, and gives the reason, when the username is taken", async () => {
    answers({ keptIn: "account", profile: mara });
    const { profile } = await open();
    refuses(409, USERNAME_REASONS.taken);
    expect(await profile.save({ ...mara, username: "tess" })).toEqual({ ok: false, reason: USERNAME_REASONS.taken, taken: true });
    expect(profile.read()).toMatchObject({ details: mara });
  });

  it("is never shown as saved when the server failed or the connection dropped", async () => {
    answers({ keptIn: "account", profile: null });
    const { profile } = await open();
    refuses(503, "Try again in a moment.");
    expect(await profile.save(mara)).toEqual({ ok: false, reason: "Try again in a moment.", taken: false });
    server.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await profile.save(mara)).toMatchObject({ ok: false, taken: false });
    server.mockResolvedValueOnce(new Response("<html>Bad gateway</html>", { status: 502 }));
    expect(await profile.skip()).toMatchObject({ ok: false, taken: false });
    expect(profile.read()).toMatchObject({ details: null });
  });

  it("asks nothing when what was typed breaks a rule", async () => {
    answers({ keptIn: "account", profile: null });
    const { profile } = await open();
    expect(await profile.save({ ...mara, username: "admin" })).toEqual({ ok: false, reason: USERNAME_REASONS.reserved, taken: false });
    expect(server).toHaveBeenCalledTimes(1);
  });

  it("is made by the server when a person skips", async () => {
    answers({ keptIn: "account", profile: null });
    const { profile } = await open();
    const given = { username: "grainy_projector", displayName: "Grainy Projector", about: "", ...noExtras };
    answers({ keptIn: "account", profile: given });
    expect(await profile.skip()).toEqual({ ok: true, details: given });
    expect(server).toHaveBeenLastCalledWith("/api/v1/me/profile/skip", { method: "POST" });
    expect(profile.read()).toMatchObject({ details: given });
  });

  it("never touches a profile this browser kept, because it may be someone else's", async () => {
    const items = browser({ [PROFILE_KEY]: JSON.stringify(mara) });
    // Tess signs in on the browser where Mara set up her profile before there was a database.
    answers({ keptIn: "account", profile: null });
    const { profile, stop } = await open();
    expect(profile.read()).toEqual({ status: "ready", keptIn: "account", details: null });

    answers({ keptIn: "account", profile: tess });
    await profile.skip();
    answers({ keptIn: "account", profile: tess });
    await profile.save(tess);
    expect(profile.read()).toMatchObject({ details: tess });
    stop();

    // And later on the same open page Tess has a profile, and it is hers.
    answers({ keptIn: "account", profile: tess });
    expect((await open()).profile.read()).toMatchObject({ details: tess });
    expect(JSON.parse(items.get(PROFILE_KEY) ?? "")).toEqual(mara);
  });

  it("drops a link from the server that people should not press, and keeps the rest", async () => {
    answers({ keptIn: "account", profile: { ...mara, link: "javascript:alert(1)" } });
    const { profile } = await open();
    expect(profile.read()).toMatchObject({ details: { ...mara, link: "" } });
  });

  it("is forgotten when the last screen closes, so the next person to sign in never sees it", async () => {
    answers({ keptIn: "account", profile: mara });
    const { profile, stop } = await open();
    stop();
    expect(profile.read()).toEqual({ status: "loading" });
  });

  it("ignores an answer that comes back after the screens closed", async () => {
    let reply: (response: Response) => void = () => {};
    server.mockReturnValueOnce(new Promise((resolve) => (reply = resolve)));
    const profile = createMyProfile(undefined, true);
    profile.subscribe(() => {})();
    reply(Response.json({ keptIn: "account", profile: mara }));
    await new Promise((resolve) => setTimeout(resolve));
    expect(profile.read()).toEqual({ status: "loading" });
  });
});

describe("when the server cannot say", () => {
  it("is failed, not a person without a profile, and can be asked again", async () => {
    refuses(503, "Try again in a moment.");
    const { profile } = await open();
    expect(profile.read()).toEqual({ status: "failed" });
    answers({ keptIn: "account", profile: mara });
    await profile.load();
    expect(profile.read()).toMatchObject({ details: mara });
  });
});

describe("a profile kept in this browser", () => {
  it("is used where the server has no database", async () => {
    const items = browser({ [PROFILE_KEY]: JSON.stringify(mara) });
    answers({ keptIn: "browser" });
    const { profile, onChange } = await open();
    expect(profile.read()).toEqual({ status: "ready", keptIn: "browser", details: mara });

    onChange.mockClear();
    const changed = { ...mara, about: "New line." };
    expect(await profile.save(changed)).toEqual({ ok: true, details: changed });
    expect(JSON.parse(items.get(PROFILE_KEY) ?? "")).toEqual(changed);
    expect(profile.read()).toMatchObject({ details: changed });
    expect(onChange).toHaveBeenCalled();
    expect(server).toHaveBeenCalledTimes(1);
  });

  it("is used without asking anyone on a laptop with no sign-in keys", async () => {
    const { profile } = await open(false);
    expect(profile.read()).toEqual({ status: "ready", keptIn: "browser", details: null });
    expect(server).not.toHaveBeenCalled();
  });
});
