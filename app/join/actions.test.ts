import { beforeEach, describe, expect, it, vi } from "vitest";
import { submitEmailForm } from "./actions";

const TESS = "11111111-1111-4111-8111-111111111111";

const supabase = vi.hoisted(() => ({ signInWithPassword: vi.fn(), signUp: vi.fn() }));
vi.mock("@/lib/supabase/env", () => ({ supabaseConfigured: true }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: supabase }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ origin: "https://halation.example" }) }));
// Next.js stops an action by throwing. This keeps the address in the message.
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`sent to ${path}`);
  },
}));

const profiles = vi.hoisted(() => ({ openProfile: vi.fn() }));
vi.mock("@/lib/profile/saved", () => profiles);
vi.mock("@/lib/db", () => ({ databaseConfigured: () => true, logDatabaseFailure: () => {} }));

function submit(mode: "sign-in" | "sign-up", next = "/films") {
  const form = new FormData();
  for (const [name, value] of Object.entries({ mode, email: "tess@example.com", password: "a long password", next })) {
    form.set(name, value);
  }
  return submitEmailForm({ message: "" }, form);
}

beforeEach(() => {
  supabase.signInWithPassword.mockReset().mockResolvedValue({ data: { user: { id: TESS } }, error: null });
  supabase.signUp.mockReset().mockResolvedValue({ data: { session: null }, error: null });
  profiles.openProfile.mockReset().mockResolvedValue(null);
});

describe("signing in with an email", () => {
  it("ends a first sign-in on the welcome step, as the person Supabase says it is", async () => {
    await expect(submit("sign-in")).rejects.toThrow("sent to /welcome?next=%2Ffilms");
    expect(profiles.openProfile).toHaveBeenCalledExactlyOnceWith(TESS);
  });

  it("sends a person with a username to the page they were going to", async () => {
    profiles.openProfile.mockResolvedValue({ username: "tess" });
    await expect(submit("sign-in")).rejects.toThrow("sent to /films");
    await expect(submit("sign-in", "https://evil.example")).rejects.toThrow(/^sent to \/$/);
  });

  it("opens nobody's profile when the password is wrong", async () => {
    supabase.signInWithPassword.mockResolvedValue({ data: { user: null }, error: new Error("wrong") });
    expect(await submit("sign-in")).toEqual({ message: "That email and password do not match an account." });
    expect(profiles.openProfile).not.toHaveBeenCalled();
  });
});

describe("creating an account", () => {
  it("goes to the welcome step when Supabase signs the person in right away", async () => {
    supabase.signUp.mockResolvedValue({ data: { session: { user: { id: TESS } } }, error: null });
    await expect(submit("sign-up")).rejects.toThrow("sent to /welcome?next=%2Ffilms");
    expect(profiles.openProfile).toHaveBeenCalledExactlyOnceWith(TESS);
  });

  it("asks them to open the link in their email otherwise, and opens no profile yet", async () => {
    expect(await submit("sign-up")).toMatchObject({ sent: true });
    expect(profiles.openProfile).not.toHaveBeenCalled();
    expect(supabase.signUp.mock.lastCall?.[0].options.emailRedirectTo).toBe(
      "https://halation.example/auth/callback?next=%2Ffilms",
    );
  });
});
