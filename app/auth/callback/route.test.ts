import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { GET } from "./route";

const supabase = vi.hoisted(() => ({ exchangeCodeForSession: vi.fn() }));
const profiles = vi.hoisted(() => ({ openProfile: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: supabase }) }));
vi.mock("@/lib/profile/saved", () => profiles);
vi.mock("@/lib/db", () => ({ databaseConfigured: () => true }));

// The rate limit itself is tested in lib/limits. Here it lets everything through, unless a test has it say "wait".
const overLimit = vi.hoisted(() => vi.fn(async (name: string, person: string | null, options?: object): Promise<number | null> => (void [name, person, options], null)));
vi.mock("@/lib/limits", () => ({ overLimit }));

/** Where a person who comes back from Google, or from the link in their email, is sent. */
async function sentTo(search: string) {
  const response = await GET(new NextRequest(`https://halation.example/auth/callback${search}`));
  return response.headers.get("location");
}

beforeEach(() => {
  overLimit.mockClear();
  supabase.exchangeCodeForSession.mockReset().mockResolvedValue({ data: { user: { id: "tess-id" } }, error: null });
  profiles.openProfile.mockReset().mockResolvedValue({ username: "tess" });
});

it("ends a first sign-in on the welcome step, as the person Supabase says it is", async () => {
  profiles.openProfile.mockResolvedValue(null);
  expect(await sentTo("?code=one-time&next=%2Ffilms")).toBe("https://halation.example/welcome?next=%2Ffilms");
  expect(supabase.exchangeCodeForSession).toHaveBeenCalledExactlyOnceWith("one-time");
  expect(profiles.openProfile).toHaveBeenCalledExactlyOnceWith("tess-id");
});

it.each([
  ["/films", "/films"],
  ["https://evil.example", "/"],
  ["/\\evil.example", "/"],
  ["/\t/evil.example", "/"],
])("sends a person with a username who was going to %j to %s on our site", async (next, path) => {
  expect(await sentTo(`?code=one-time&next=${encodeURIComponent(next)}`)).toBe(`https://halation.example${path}`);
});

it.each(["?code=old", ""])("sends a refused or missing code (%j) back to the join page, and opens nobody's profile", async (search) => {
  supabase.exchangeCodeForSession.mockResolvedValue({ data: { user: null }, error: new Error("expired") });
  expect(await sentTo(search)).toBe("https://halation.example/join?error=sign-in");
  expect(profiles.openProfile).not.toHaveBeenCalled();
});

it("counts each return against the network address, and over the limit exchanges no code", async () => {
  await sentTo("?code=one-time");
  expect(overLimit).toHaveBeenCalledExactlyOnceWith("sign-in", null);

  supabase.exchangeCodeForSession.mockClear();
  overLimit.mockResolvedValueOnce(300);
  const response = await GET(new NextRequest("https://halation.example/auth/callback?code=one-time&next=%2Ffilms"));
  expect(response.headers.get("location")).toBe("https://halation.example/join?error=too-many");
  expect(response.headers.get("Retry-After")).toBe("300");
  expect(supabase.exchangeCodeForSession).not.toHaveBeenCalled();
  expect(profiles.openProfile).toHaveBeenCalledTimes(1);
});
