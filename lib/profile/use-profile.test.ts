import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProfileAnswer } from "./details";
import { PROFILE_KEY } from "./store";
import { createMyProfile } from "./use-profile";
import { USERNAME_REASONS } from "./username";

const mara = { username: "mara", displayName: "Mara Okafor", about: "Slow films.", link: "", pronouns: "", showCounts: true };
const tess = { ...mara, username: "tess", displayName: "Tess Lindqvist" };

/** What this browser kept before the page opened. */
const items = new Map<string, string>();

const server = vi.fn<(route: string, init: RequestInit) => Promise<Response>>();
const answers = (answer: ProfileAnswer) => server.mockResolvedValueOnce(Response.json(answer));
const refuses = (status: number, error: string) => server.mockResolvedValueOnce(Response.json({ error }, { status }));

/** The profile as a screen sees it, once the first answer is in. */
async function open(hasSignIn = true) {
  const profile = createMyProfile(hasSignIn);
  const stop = profile.subscribe(() => {});
  await vi.waitFor(() => expect(profile.read().status).not.toBe("loading"));
  return { profile, stop };
}

beforeEach(() => {
  items.clear();
  server.mockReset();
  vi.stubGlobal("fetch", server);
  vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {} });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a profile kept in the account", () => {
  it("is saved on the server, and shown as the server saved it", async () => {
    answers({ keptIn: "account", profile: null, picture: null });
    const { profile } = await open();
    expect(profile.read()).toEqual({ status: "ready", keptIn: "account", details: null, picture: null });

    answers({ keptIn: "account", profile: { ...mara, about: "As saved." }, picture: null });
    expect(await profile.save({ ...mara, username: " Mara " })).toEqual({ ok: true, details: { ...mara, about: "As saved." } });
    expect(server).toHaveBeenLastCalledWith("/api/v1/me/profile", expect.objectContaining({ method: "PUT", body: JSON.stringify(mara) }));
    expect(profile.read()).toMatchObject({ details: { about: "As saved." } });
  });

  it("is made by the server when a person skips", async () => {
    answers({ keptIn: "account", profile: null, picture: null });
    const { profile } = await open();
    answers({ keptIn: "account", profile: tess, picture: null });
    expect(await profile.skip()).toEqual({ ok: true, details: tess });
    expect(server).toHaveBeenLastCalledWith("/api/v1/me/profile/skip", { method: "POST" });
    expect(profile.read()).toMatchObject({ details: tess });
  });

  it.each([
    ["the username is taken", () => refuses(409, USERNAME_REASONS.taken), { reason: USERNAME_REASONS.taken, taken: true }],
    ["the server failed", () => refuses(503, "Try again."), { reason: "Try again.", taken: false }],
    ["the connection dropped", () => server.mockRejectedValueOnce(new TypeError("Failed to fetch")), { taken: false }],
    ["something else answered", () => server.mockResolvedValueOnce(new Response("<html>", { status: 502 })), { taken: false }],
  ])("is not shown as saved when %s", async (_, answer, refused) => {
    answers({ keptIn: "account", profile: mara, picture: null });
    const { profile } = await open();
    answer();
    expect(await profile.save(tess)).toMatchObject({ ok: false, ...refused });
    expect(profile.read()).toMatchObject({ details: mara });
  });

  it("asks nothing when what was typed breaks a rule", async () => {
    answers({ keptIn: "account", profile: null, picture: null });
    const { profile } = await open();
    expect(await profile.save({ ...mara, username: "admin" })).toEqual({ ok: false, reason: USERNAME_REASONS.reserved, taken: false });
    expect(server).toHaveBeenCalledTimes(1);
  });

  it("never touches a profile this browser kept, because it may be someone else's", async () => {
    items.set(PROFILE_KEY, JSON.stringify(mara));
    // Tess signs in on the browser where Mara set up her profile before there was a database.
    answers({ keptIn: "account", profile: null, picture: null });
    const { profile } = await open();
    expect(profile.read()).toEqual({ status: "ready", keptIn: "account", details: null, picture: null });

    answers({ keptIn: "account", profile: tess, picture: null });
    await profile.skip();
    answers({ keptIn: "account", profile: tess, picture: null });
    await profile.save(tess);
    expect(profile.read()).toMatchObject({ details: tess });
    expect(JSON.parse(items.get(PROFILE_KEY) ?? "")).toEqual(mara);
  });

  it("drops a link from the server that people should not press, and keeps the rest", async () => {
    answers({ keptIn: "account", profile: { ...mara, link: "javascript:alert(1)" }, picture: null });
    expect((await open()).profile.read()).toMatchObject({ details: mara });
  });

  it("is forgotten when the last screen closes, so the next person to sign in never sees it", async () => {
    answers({ keptIn: "account", profile: mara, picture: null });
    const { profile, stop } = await open();
    stop();
    expect(profile.read()).toMatchObject({ status: "loading", details: null });

    // Nor does an answer that comes back after the screens closed.
    answers({ keptIn: "account", profile: mara, picture: null });
    profile.subscribe(() => {})();
    await new Promise((resolve) => setTimeout(resolve));
    expect(profile.read()).toMatchObject({ status: "loading", details: null });
  });
});

it("is failed when the server cannot say, not a person without a profile, and can be asked again", async () => {
  refuses(503, "Try again.");
  const { profile } = await open();
  expect(profile.read()).toMatchObject({ status: "failed", keptIn: null });
  answers({ keptIn: "account", profile: mara, picture: null });
  await profile.load();
  expect(profile.read()).toMatchObject({ details: mara });
});

it.each([
  ["where the server has no database", true, 1],
  ["on a laptop with no sign-in keys, without asking anyone", false, 0],
])("is kept in this browser %s", async (_, hasSignIn, questions) => {
  items.set(PROFILE_KEY, JSON.stringify(mara));
  if (hasSignIn) answers({ keptIn: "browser" });
  const { profile } = await open(hasSignIn);
  expect(profile.read()).toEqual({ status: "ready", keptIn: "browser", details: mara, picture: null });

  expect(await profile.save(tess)).toEqual({ ok: true, details: tess });
  expect(JSON.parse(items.get(PROFILE_KEY) ?? "")).toEqual(tess);
  expect(profile.read()).toMatchObject({ details: tess });
  expect(server).toHaveBeenCalledTimes(questions);
});
