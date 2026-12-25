import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { GET } from "./route";

const supabase = vi.hoisted(() => ({ verifyOtp: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: supabase }) }));

// The rate limit itself is tested in lib/limits. Here it lets everything through, unless a test has it say "wait".
const overLimit = vi.hoisted(() => vi.fn(async (name: string, person: string | null, options?: object): Promise<number | null> => (void [name, person, options], null)));
vi.mock("@/lib/limits", () => ({ overLimit }));

/** Where a person who opens the link in their "forgot password" email is sent. */
async function sentTo(search: string) {
  const response = await GET(new NextRequest(`https://halation.example/auth/recover${search}`));
  return response.headers.get("location");
}

beforeEach(() => {
  overLimit.mockClear();
  supabase.verifyOtp.mockReset().mockResolvedValue({ data: { user: { id: "tess-id" } }, error: null });
});

it("checks the link's token with Supabase as a password reset, and opens “Set a new password”", async () => {
  expect(await sentTo("?next=%2F&token_hash=pkce_one-time")).toBe("https://halation.example/join/new-password");
  expect(supabase.verifyOtp).toHaveBeenCalledExactlyOnceWith({ type: "recovery", token_hash: "pkce_one-time" });
});

it("never checks the token as any other kind of link, whatever the address says", async () => {
  await sentTo("?token_hash=one-time&type=signup");
  expect(supabase.verifyOtp).toHaveBeenCalledExactlyOnceWith({ type: "recovery", token_hash: "one-time" });
});

it.each([
  ["/films", "?next=%2Ffilms"],
  ["/films?sort=newest", "?next=%2Ffilms%3Fsort%3Dnewest"],
  ["https://evil.example", ""],
  ["//evil.example", ""],
  ["/\\evil.example", ""],
  ["/\t/evil.example", ""],
  ["/join", ""],
  ["/join/new-password", ""],
  ["/auth/recover?token_hash=again", ""],
])("carries a person who was going to %j on with %j, and only ever to our own site", async (next, carried) => {
  expect(await sentTo(`?next=${encodeURIComponent(next)}&token_hash=one-time`)).toBe(`https://halation.example/join/new-password${carried}`);
  supabase.verifyOtp.mockResolvedValue({ data: { user: null }, error: new Error("expired") });
  const expired = new URL((await sentTo(`?next=${encodeURIComponent(next)}&token_hash=one-time`))!);
  expect(expired.origin + expired.pathname).toBe("https://halation.example/join/new-password");
  expect(expired.searchParams.get("link")).toBe("expired");
  expect(expired.searchParams.get("next")).toBe(carried ? next : null);
});

it("says the link has expired when Supabase refuses the token: too old, or opened before", async () => {
  supabase.verifyOtp.mockResolvedValue({ data: { user: null }, error: { code: "otp_expired" } });
  expect(await sentTo("?token_hash=used")).toBe("https://halation.example/join/new-password?link=expired");
});

it.each(["", "?token_hash=", "?code=one-time", `?token_hash=${"a".repeat(501)}`])("says the same for a link with no token it can read (%j), and asks Supabase nothing", async (search) => {
  expect(await sentTo(search)).toBe("https://halation.example/join/new-password?link=expired");
  expect(supabase.verifyOtp).not.toHaveBeenCalled();
});

it("counts each link opened against the network address, and over the limit checks no token", async () => {
  await sentTo("?token_hash=one-time");
  expect(overLimit).toHaveBeenCalledExactlyOnceWith("sign-in", null);

  supabase.verifyOtp.mockClear();
  overLimit.mockResolvedValueOnce(300);
  const response = await GET(new NextRequest("https://halation.example/auth/recover?token_hash=one-time"));
  expect(response.headers.get("location")).toBe("https://halation.example/join?error=too-many");
  expect(response.headers.get("Retry-After")).toBe("300");
  expect(supabase.verifyOtp).not.toHaveBeenCalled();
});
