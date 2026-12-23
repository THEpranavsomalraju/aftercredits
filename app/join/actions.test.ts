import { beforeEach, expect, it, vi } from "vitest";
import { submitEmailForm } from "./actions";

const supabase = vi.hoisted(() => ({ signInWithPassword: vi.fn(), signUp: vi.fn() }));
const profiles = vi.hoisted(() => ({ openProfile: vi.fn() }));
vi.mock("@/lib/supabase/env", () => ({ supabaseConfigured: true }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: supabase }) }));
vi.mock("@/lib/profile/saved", () => profiles);
vi.mock("@/lib/db", () => ({ databaseConfigured: () => true }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ origin: "https://halation.example" }) }));
// Next.js stops an action by throwing. This keeps the address in the message.
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`sent to ${path}`);
  },
}));

function submit(mode: "sign-in" | "sign-up") {
  const form = new FormData();
  form.set("mode", mode);
  form.set("email", "tess@example.com");
  form.set("password", "a long password");
  form.set("next", "/films");
  return submitEmailForm({ message: "" }, form);
}

beforeEach(() => {
  const user = { id: "tess-id" };
  supabase.signInWithPassword.mockReset().mockResolvedValue({ data: { user }, error: null });
  supabase.signUp.mockReset().mockResolvedValue({ data: { session: { user } }, error: null });
  profiles.openProfile.mockReset().mockResolvedValue(null);
});

it.each(["sign-in", "sign-up"] as const)("ends a first %s on the welcome step, as the person Supabase says it is", async (mode) => {
  await expect(submit(mode)).rejects.toThrow("sent to /welcome?next=%2Ffilms");
  expect(profiles.openProfile).toHaveBeenCalledExactlyOnceWith("tess-id");
});

it("sends a person with a username to the page they were going to", async () => {
  profiles.openProfile.mockResolvedValue({ username: "tess" });
  await expect(submit("sign-in")).rejects.toThrow("sent to /films");
});

it("opens nobody's profile when the password is wrong, or while the email is not confirmed", async () => {
  supabase.signInWithPassword.mockResolvedValue({ data: { user: null }, error: new Error("wrong") });
  expect(await submit("sign-in")).toEqual({ message: "That email and password do not match an account." });
  supabase.signUp.mockResolvedValue({ data: { session: null }, error: null });
  expect(await submit("sign-up")).toMatchObject({ sent: true });
  expect(profiles.openProfile).not.toHaveBeenCalled();
});
