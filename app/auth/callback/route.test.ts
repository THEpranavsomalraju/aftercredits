import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const TESS = "11111111-1111-4111-8111-111111111111";

const supabase = vi.hoisted(() => ({ exchangeCodeForSession: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: supabase }) }));

const profiles = vi.hoisted(() => ({ openProfile: vi.fn() }));
vi.mock("@/lib/profile/saved", () => profiles);
vi.mock("@/lib/db", () => ({ databaseConfigured: () => true, logDatabaseFailure: () => {} }));

/** Where a person who comes back from Google, or from the link in their email, is sent. */
async function sentTo(search: string) {
  const response = await GET(new NextRequest(`https://halation.example/auth/callback${search}`));
  expect(response.status).toBe(307);
  return response.headers.get("location");
}

beforeEach(() => {
  supabase.exchangeCodeForSession.mockReset().mockResolvedValue({ data: { user: { id: TESS } }, error: null });
  profiles.openProfile.mockReset().mockResolvedValue(null);
});

describe("coming back from sign-in", () => {
  it("opens the profile of the person Supabase says it is, and ends a first sign-in on the welcome step", async () => {
    expect(await sentTo("?code=one-time&next=%2Ffilms")).toBe("https://halation.example/welcome?next=%2Ffilms");
    expect(supabase.exchangeCodeForSession).toHaveBeenCalledExactlyOnceWith("one-time");
    expect(profiles.openProfile).toHaveBeenCalledExactlyOnceWith(TESS);
  });

  it("sends a person with a username to the page they were going to", async () => {
    profiles.openProfile.mockResolvedValue({ username: "tess" });
    expect(await sentTo("?code=one-time&next=%2Ffilms")).toBe("https://halation.example/films");
  });

  it("never sends anyone to another website", async () => {
    profiles.openProfile.mockResolvedValue({ username: "tess" });
    for (const next of ["https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example"]) {
      const address = await sentTo(`?code=one-time&next=${encodeURIComponent(next)}`);
      expect(new URL(address ?? "").host, next).toBe("halation.example");
    }
  });

  it("sends a refused or missing code back to the join page, and opens nobody's profile", async () => {
    supabase.exchangeCodeForSession.mockResolvedValue({ data: { user: null }, error: new Error("expired") });
    expect(await sentTo("?code=old")).toBe("https://halation.example/join?error=sign-in");
    expect(await sentTo("")).toBe("https://halation.example/join?error=sign-in");
    expect(profiles.openProfile).not.toHaveBeenCalled();
  });
});
