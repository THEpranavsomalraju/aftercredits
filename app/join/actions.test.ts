import { beforeEach, expect, it, vi } from "vitest";
import { RATE_LIMITS } from "@/lib/config";
import { askForResetLink, submitEmailForm } from "./actions";

const supabase = vi.hoisted(() => ({ signInWithPassword: vi.fn(), signUp: vi.fn(), resetPasswordForEmail: vi.fn() }));
// What the action leaves for after its answer has gone out. A test runs it by hand.
const later = vi.hoisted(() => ({ work: [] as (() => Promise<void>)[] }));
vi.mock("next/server", () => ({ after: (work: () => Promise<void>) => void later.work.push(work) }));
const profiles = vi.hoisted(() => ({ openProfile: vi.fn() }));
vi.mock("@/lib/supabase/env", () => ({ supabaseConfigured: true }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: supabase }), createClientWithoutSession: () => ({ auth: supabase }) }));
vi.mock("@/lib/profile/saved", () => profiles);
vi.mock("@/lib/db", () => ({ databaseConfigured: () => true }));

// The rate limit itself is tested in lib/limits. Here it lets everything through, unless a test has it say "wait".
const overLimit = vi.hoisted(() => vi.fn(async (name: string, person: string | null, options?: object): Promise<number | null> => (void [name, person, options], null)));
vi.mock("@/lib/limits", () => ({ overLimit }));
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
  overLimit.mockReset().mockResolvedValue(null);
  later.work = [];
  supabase.resetPasswordForEmail.mockReset().mockResolvedValue({ data: {}, error: null });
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
  expect(await submit("sign-in")).toEqual({ message: "That email and password don’t match an account." });
  supabase.signUp.mockResolvedValue({ data: { session: null }, error: null });
  expect(await submit("sign-up")).toMatchObject({ sent: true });
  expect(profiles.openProfile).not.toHaveBeenCalled();
});

it.each(["sign-in", "sign-up"] as const)("counts each %s against the network address, and over the limit asks Supabase nothing", async (mode) => {
  await expect(submit(mode)).rejects.toThrow("sent to");
  expect(overLimit).toHaveBeenCalledExactlyOnceWith("sign-in", null);

  supabase.signInWithPassword.mockClear();
  supabase.signUp.mockClear();
  overLimit.mockResolvedValueOnce(420);
  expect(await submit(mode)).toEqual({ message: "That’s too many in a short time. Try again in 7 minutes." });
  expect(supabase.signInWithPassword).not.toHaveBeenCalled();
  expect(supabase.signUp).not.toHaveBeenCalled();
});

// "Forgot password?" (#340).
const SENT = { sent: true, message: "If that email has an account, a link to set a new password is on its way." };

function forgot(email: unknown = "tess@example.com", next = "/films") {
  const form = new FormData();
  if (typeof email === "string") form.set("email", email);
  form.set("next", next);
  return askForResetLink({ message: "" }, form);
}

it("gives one answer whatever Supabase makes of the email, and gives it before Supabase is asked", async () => {
  const answers = [
    { data: {}, error: null },
    { data: null, error: { code: "over_email_send_rate_limit", name: "AuthApiError" } },
    { data: null, error: { name: "AuthRetryableFetchError" } },
  ];
  for (const answer of answers) {
    supabase.resetPasswordForEmail.mockReset().mockResolvedValue(answer);
    expect(await forgot()).toEqual(SENT);
    // Nothing about the account can be read from the answer or from how long it took: Supabase has not been asked yet.
    expect(supabase.resetPasswordForEmail).not.toHaveBeenCalled();
  }
  supabase.resetPasswordForEmail.mockReset().mockRejectedValue(new Error("no answer"));
  expect(await forgot()).toEqual(SENT);

  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  for (const work of later.work) await work();
  // What is logged when the email was not sent never names the email.
  expect(log.mock.calls.flat().join(" ")).not.toContain("tess");
  log.mockRestore();
});

it("asks Supabase for the email afterwards, with a link back to our own route that carries the page", async () => {
  expect(await forgot("  Tess@Example.com ", "/films?sort=newest")).toEqual(SENT);
  await later.work[0]();
  expect(supabase.resetPasswordForEmail).toHaveBeenCalledExactlyOnceWith("tess@example.com", {
    redirectTo: "https://halation.example/auth/recover?next=%2Ffilms%3Fsort%3Dnewest",
  });
});

it.each(["https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example", "/join", "/auth/callback"])("never carries %j through the email", async (next) => {
  await forgot("tess@example.com", next);
  await later.work[0]();
  expect(supabase.resetPasswordForEmail.mock.calls[0][1]).toEqual({ redirectTo: "https://halation.example/auth/recover?next=%2F" });
});

it("counts each ask against the network address and against the email, under the email as it is tidied", async () => {
  await forgot("  Tess@Example.com ");
  expect(overLimit.mock.calls).toEqual([
    ["password-reset-address", null],
    ["password-reset-email", "email:tess@example.com"],
  ]);
  // A person asks a few times. A script that tries a list of emails is stopped.
  expect(RATE_LIMITS["password-reset-email"].max).toBeLessThan(RATE_LIMITS["password-reset-address"].max);
});

it.each([
  ["the address", [600, null]],
  ["the email", [null, 600]],
  ["both", [60, 600]],
])("over the limit for %s it says when to try again, counts both, and sends nothing", async (_which, waits) => {
  overLimit.mockResolvedValueOnce(waits[0]).mockResolvedValueOnce(waits[1]);
  expect(await forgot()).toEqual({ message: "That’s too many in a short time. Try again in 10 minutes." });
  expect(overLimit).toHaveBeenCalledTimes(2);
  expect(later.work).toEqual([]);
});

it.each(["tess", "", null])("refuses %j as an email, and counts and sends nothing", async (email) => {
  expect(await forgot(email)).toEqual({ message: "Enter a valid email address." });
  expect(overLimit).not.toHaveBeenCalled();
  expect(later.work).toEqual([]);
});
