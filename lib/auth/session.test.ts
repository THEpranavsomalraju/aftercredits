import { AuthRetryableFetchError, AuthSessionMissingError } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isSignedIn, requireUser } from "./session";

const keys = vi.hoisted(() => ({ configured: true }));
vi.mock("@/lib/supabase/env", () => ({
  get supabaseConfigured() {
    return keys.configured;
  },
}));

// Stands in for Supabase. It has getUser() only, so reading the unchecked session from the cookie would fail these tests.
const getUser = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser } }) }));

const TESS = "11111111-1111-4111-8111-111111111111";
const SOMEONE_ELSE = "22222222-2222-4222-8222-222222222222";

const signedInAs = (id: string) => ({ data: { user: { id, email: "tess@example.com" } }, error: null });
const refusedWith = (error: Error) => ({ data: { user: null }, error });

// A sample route, written the way CONTRIBUTING.md shows. `save` stands in for the database.
const save = vi.fn();
async function PUT(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const { review } = await request.json();
  save(user.id, review);
  return Response.json({ user });
}

// The browser says it is someone else. The route must not care.
const send = () =>
  PUT(
    new Request("http://localhost/api/v1/sample", {
      method: "PUT",
      body: JSON.stringify({ review: "Quiet and kind.", userId: SOMEONE_ELSE }),
    }),
  );

async function expectRefused(response: Response) {
  expect(response.status).toBe(401);
  // The whole body, so a reason can never slip in.
  expect(await response.json()).toEqual({ error: "Sign in first." });
  expect(save).not.toHaveBeenCalled();
}

beforeEach(() => {
  keys.configured = true;
  getUser.mockReset();
  save.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("a route that calls requireUser", () => {
  it("refuses a signed-out request with a 401, before doing anything", async () => {
    getUser.mockResolvedValue(refusedWith(new AuthSessionMissingError()));
    await expectRefused(await send());
  });

  it("gives a signed-in request the id Supabase checked, and nothing else about them", async () => {
    getUser.mockResolvedValue(signedInAs(TESS));
    const response = await send();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ user: { id: TESS } });
    expect(save).toHaveBeenCalledExactlyOnceWith(TESS, "Quiet and kind.");
  });

  it("refuses when Supabase cannot be reached", async () => {
    getUser.mockResolvedValue(refusedWith(new AuthRetryableFetchError("fetch failed", 0)));
    await expectRefused(await send());
  });

  it("stops when the Supabase client itself breaks", async () => {
    getUser.mockRejectedValue(new Error("unexpected"));
    // Next.js turns this into a 500. What matters is that the route went no further.
    await expect(send()).rejects.toThrow("unexpected");
    expect(save).not.toHaveBeenCalled();
  });

  it.each(["production", "preview", "development"])("refuses when there are no Supabase keys (%s)", async (env) => {
    keys.configured = false;
    vi.stubEnv("VERCEL_ENV", env);
    await expectRefused(await send());
    expect(getUser).not.toHaveBeenCalled();
  });
});

describe("isSignedIn", () => {
  it("is true only when Supabase knows the person", async () => {
    getUser.mockResolvedValue(signedInAs(TESS));
    expect(await isSignedIn()).toBe(true);
    getUser.mockResolvedValue(refusedWith(new AuthSessionMissingError()));
    expect(await isSignedIn()).toBe(false);
  });

  it("counts everyone as signed in on a laptop with no keys, never on the live site", async () => {
    keys.configured = false;
    vi.stubEnv("VERCEL_ENV", "development");
    expect(await isSignedIn()).toBe(true);
    vi.stubEnv("VERCEL_ENV", "production");
    expect(await isSignedIn()).toBe(false);
  });
});
