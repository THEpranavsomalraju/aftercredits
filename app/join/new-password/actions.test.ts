import { beforeEach, expect, it, vi } from "vitest";
import { PASSWORD_MAX_CHARS, PASSWORD_MIN_CHARS, RECOVERY_SESSION_MINUTES } from "@/lib/config";
import { setNewPassword } from "./actions";

const supabase = vi.hoisted(() => ({ getClaims: vi.fn(), updateUser: vi.fn(), signOut: vi.fn(), signInWithPassword: vi.fn() }));
const profiles = vi.hoisted(() => ({ openProfile: vi.fn() }));
vi.mock("@/lib/supabase/env", () => ({ supabaseConfigured: true }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: supabase }) }));
vi.mock("@/lib/profile/saved", () => profiles);
vi.mock("@/lib/db", () => ({ databaseConfigured: () => true }));

// The rate limit itself is tested in lib/limits. Here it lets everything through, unless a test has it say "wait".
const overLimit = vi.hoisted(() => vi.fn(async (name: string, person: string | null, options?: object): Promise<number | null> => (void [name, person, options], null)));
vi.mock("@/lib/limits", () => ({ overLimit }));
// Next.js stops an action by throwing. This keeps the address in the message.
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`sent to ${path}`);
  },
}));

const NEW = "a new long password";
const secondsAgo = (seconds: number) => Math.floor(Date.now() / 1000) - seconds;

/** The session the request carries: how it began, how long ago, and the ways in the account has. */
function signedIn(method: string | null, { ago = 5, providers = ["email"] } = {}) {
  const claims = method && { sub: "tess-id", email: "tess@example.com", amr: [{ method, timestamp: secondsAgo(ago) }], app_metadata: { providers } };
  supabase.getClaims.mockResolvedValue({ data: claims ? { claims } : null, error: null });
}

function submit(password: unknown = NEW, next = "/films") {
  const form = new FormData();
  if (typeof password === "string") form.set("password", password);
  form.set("next", next);
  return setNewPassword({ message: "" }, form);
}

const nothingChanged = () => {
  expect(supabase.updateUser).not.toHaveBeenCalled();
  expect(supabase.signOut).not.toHaveBeenCalled();
  expect(supabase.signInWithPassword).not.toHaveBeenCalled();
};

beforeEach(() => {
  overLimit.mockReset().mockResolvedValue(null);
  signedIn("otp");
  supabase.updateUser.mockReset().mockResolvedValue({ data: { user: { id: "tess-id" } }, error: null });
  supabase.signOut.mockReset().mockResolvedValue({ error: null });
  supabase.signInWithPassword.mockReset().mockResolvedValue({ data: { user: { id: "tess-id" } }, error: null });
  profiles.openProfile.mockReset().mockResolvedValue({ username: "tess" });
});

it("saves the password for a sign-in that began from the emailed link, ends every sign-in, and signs in again with it", async () => {
  await expect(submit()).rejects.toThrow("sent to /films");
  expect(supabase.updateUser).toHaveBeenCalledExactlyOnceWith({ password: NEW });
  expect(supabase.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "global" });
  expect(supabase.signInWithPassword).toHaveBeenCalledExactlyOnceWith({ email: "tess@example.com", password: NEW });
  // In that order: the link's sign-in is gone before the new one begins.
  expect(supabase.updateUser.mock.invocationCallOrder[0]).toBeLessThan(supabase.signOut.mock.invocationCallOrder[0]);
  expect(supabase.signOut.mock.invocationCallOrder[0]).toBeLessThan(supabase.signInWithPassword.mock.invocationCallOrder[0]);
});

it("sends a person with no username yet to the welcome step, keeping the page they were going to", async () => {
  profiles.openProfile.mockResolvedValue(null);
  await expect(submit()).rejects.toThrow("sent to /welcome?next=%2Ffilms");
});

it.each(["https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example", "/join", "/auth/callback"])("sends a person who was going to %j to our own home page", async (next) => {
  await expect(submit(NEW, next)).rejects.toThrow(/^sent to \/$/);
});

const EXPIRED = { expired: true, message: "That link has expired or was already used. Ask for a new one." };
const nothingCounted = () => expect(overLimit).not.toHaveBeenCalled();

it.each(["password", "oauth", "email/signup", "token_refresh"])("changes nothing for a person who is simply signed in (%s), and says the link has expired", async (method) => {
  signedIn(method);
  expect(await submit()).toEqual(EXPIRED);
  nothingChanged();
  nothingCounted();
});

it("changes nothing once the link was opened longer ago than RECOVERY_SESSION_MINUTES", async () => {
  signedIn("otp", { ago: RECOVERY_SESSION_MINUTES * 60 + 5 });
  expect(await submit()).toEqual(EXPIRED);
  nothingChanged();
});

it("says the same to a person who is not signed in, and changes nothing", async () => {
  signedIn(null);
  expect(await submit()).toEqual(EXPIRED);
  nothingChanged();
  nothingCounted();
});

it("gives an account made with Google alone no password, even through the link", async () => {
  signedIn("otp", { providers: ["google"] });
  expect(await submit()).toEqual({ message: "This account signs in with Google and has no password." });
  nothingChanged();
});

it.each([
  ["a".repeat(PASSWORD_MIN_CHARS - 1), `Use at least ${PASSWORD_MIN_CHARS} characters for your password.`],
  ["a".repeat(PASSWORD_MAX_CHARS + 1), `Use ${PASSWORD_MAX_CHARS} characters or fewer for your password.`],
  [null, "Enter a password."],
])("holds the password to the rules of sign-up (%j), before anything is counted or asked", async (password, message) => {
  expect(await submit(password)).toEqual({ message });
  expect(overLimit).not.toHaveBeenCalled();
  expect(supabase.getClaims).not.toHaveBeenCalled();
  nothingChanged();
});

it("counts each try against the person and against the network address, and over either limit changes nothing", async () => {
  await expect(submit()).rejects.toThrow("sent to");
  expect(overLimit.mock.calls).toEqual([
    ["password-set", "tess-id"],
    ["password-set", null],
  ]);

  for (const waits of [[420, null], [null, 420]]) {
    supabase.updateUser.mockClear();
    supabase.signOut.mockClear();
    supabase.signInWithPassword.mockClear();
    for (const wait of waits) overLimit.mockResolvedValueOnce(wait);
    expect(await submit()).toEqual({ message: "That’s too many in a short time. Try again in 7 minutes." });
    nothingChanged();
  }
});

it.each([
  ["same_password", "That’s already your password. Choose a different one."],
  ["weak_password", "That password is too easy to guess. Choose another."],
  ["anything_else", "Your password didn’t change. Try again."],
])("says what to do when Supabase does not save it (%s), in our words, and leaves the sign-in as it is", async (code, message) => {
  supabase.updateUser.mockResolvedValue({ data: { user: null }, error: { code, message: "Supabase's own words" } });
  expect(await submit()).toEqual({ message });
  expect(supabase.signOut).not.toHaveBeenCalled();
});

it("sends the person to sign in with the new password when the sign-in after saving fails", async () => {
  supabase.signInWithPassword.mockResolvedValue({ data: { user: null }, error: new Error("no answer") });
  await expect(submit()).rejects.toThrow(/^sent to \/join$/);
  expect(supabase.updateUser).toHaveBeenCalledTimes(1);
});
