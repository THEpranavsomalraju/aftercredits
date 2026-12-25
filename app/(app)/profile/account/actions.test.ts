import { beforeEach, expect, it, vi } from "vitest";
import { PASSWORD_MAX_CHARS, PASSWORD_MIN_CHARS } from "@/lib/config";
import { changePassword } from "./actions";

// `supabase` is the client that carries the person's sign-in. `check` is the one that keeps nothing, which only
// answers whether the current password is right.
const supabase = vi.hoisted(() => ({ getClaims: vi.fn(), updateUser: vi.fn(), signOut: vi.fn() }));
const check = vi.hoisted(() => ({ signInWithPassword: vi.fn() }));
vi.mock("@/lib/supabase/env", () => ({ supabaseConfigured: true }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: supabase }), createClientWithoutSession: () => ({ auth: check }) }));

// The rate limit itself is tested in lib/limits. Here it lets everything through, unless a test has it say "wait".
const overLimit = vi.hoisted(() => vi.fn(async (name: string, person: string | null, options?: object): Promise<number | null> => (void [name, person, options], null)));
vi.mock("@/lib/limits", () => ({ overLimit }));

const OLD = "the old password";
const NEW = "a new long password";

function signedIn(providers: string[] | null) {
  const claims = providers && { sub: "tess-id", email: "tess@example.com", amr: [{ method: "password", timestamp: 1 }], app_metadata: { providers } };
  supabase.getClaims.mockResolvedValue({ data: claims ? { claims } : null, error: null });
}

function submit(current: unknown = OLD, password: unknown = NEW) {
  const form = new FormData();
  if (typeof current === "string") form.set("current", current);
  if (typeof password === "string") form.set("password", password);
  return changePassword({ message: "" }, form);
}

const nothingChanged = () => {
  expect(supabase.updateUser).not.toHaveBeenCalled();
  expect(supabase.signOut).not.toHaveBeenCalled();
};

beforeEach(() => {
  overLimit.mockReset().mockResolvedValue(null);
  signedIn(["email"]);
  supabase.updateUser.mockReset().mockResolvedValue({ data: { user: { id: "tess-id" } }, error: null });
  supabase.signOut.mockReset().mockResolvedValue({ error: null });
  check.signInWithPassword.mockReset().mockResolvedValue({ data: { user: { id: "tess-id" } }, error: null });
});

it("checks the current password for the email of the person signed in, saves the new one, and ends every other sign-in", async () => {
  expect(await submit()).toEqual({ changed: true, message: "Password changed." });
  // The email is the session's. Nothing sent can name another account.
  expect(check.signInWithPassword).toHaveBeenCalledExactlyOnceWith({ email: "tess@example.com", password: OLD });
  expect(supabase.updateUser).toHaveBeenCalledExactlyOnceWith({ password: NEW, current_password: OLD });
  expect(supabase.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "others" });
});

it("changes nothing when the current password is wrong", async () => {
  check.signInWithPassword.mockResolvedValue({ data: { user: null }, error: { code: "invalid_credentials" } });
  expect(await submit()).toEqual({ message: "That isn’t your current password." });
  nothingChanged();
});

it("does not call a password wrong when Supabase could not check it", async () => {
  check.signInWithPassword.mockResolvedValue({ data: { user: null }, error: { code: "over_request_rate_limit" } });
  expect(await submit()).toEqual({ message: "Your password didn’t change. Try again." });
  nothingChanged();
});

it("refuses a new password that is the current one", async () => {
  expect(await submit(OLD, OLD)).toEqual({ message: "That’s already your password. Choose a different one." });
  nothingChanged();
});

it("changes nothing for a person who is not signed in", async () => {
  signedIn(null);
  expect(await submit()).toEqual({ message: "Sign in first." });
  expect(check.signInWithPassword).not.toHaveBeenCalled();
  nothingChanged();
});

it("gives an account made with Google alone no password", async () => {
  signedIn(["google"]);
  expect(await submit()).toEqual({ message: "This account signs in with Google and has no password." });
  expect(check.signInWithPassword).not.toHaveBeenCalled();
  nothingChanged();
});

it.each([
  [OLD, "a".repeat(PASSWORD_MIN_CHARS - 1), `Use at least ${PASSWORD_MIN_CHARS} characters for your password.`],
  [OLD, "a".repeat(PASSWORD_MAX_CHARS + 1), `Use ${PASSWORD_MAX_CHARS} characters or fewer for your password.`],
  [OLD, null, "Enter a password."],
  ["", NEW, "Enter your current password."],
  [null, NEW, "Enter your current password."],
])("holds what is sent to the rules (%j, %j), before anything is counted or asked", async (current, password, message) => {
  expect(await submit(current, password)).toEqual({ message });
  expect(overLimit).not.toHaveBeenCalled();
  expect(check.signInWithPassword).not.toHaveBeenCalled();
  nothingChanged();
});

it("counts each try against the person and against the network address, before the current password is checked", async () => {
  await submit();
  expect(overLimit.mock.calls).toEqual([
    ["password-change", "tess-id"],
    ["password-change", null],
  ]);

  for (const waits of [[420, null], [null, 420]]) {
    check.signInWithPassword.mockClear();
    supabase.updateUser.mockClear();
    supabase.signOut.mockClear();
    overLimit.mockResolvedValueOnce(waits[0]).mockResolvedValueOnce(waits[1]);
    expect(await submit()).toEqual({ message: "That’s too many in a short time. Try again in 7 minutes." });
    // Over the limit, not even a guess at the current password gets through.
    expect(check.signInWithPassword).not.toHaveBeenCalled();
    nothingChanged();
  }
});

it.each([
  ["weak_password", "That password is too easy to guess. Choose another."],
  ["current_password_mismatch", "That isn’t your current password."],
  ["anything_else", "Your password didn’t change. Try again."],
])("says what to do when Supabase does not save it (%s), in our words", async (code, message) => {
  supabase.updateUser.mockResolvedValue({ data: { user: null }, error: { code, message: "Supabase's own words" } });
  expect(await submit()).toEqual({ message });
  expect(supabase.signOut).not.toHaveBeenCalled();
});
