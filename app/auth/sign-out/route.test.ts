import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import * as route from "./route";

const test = vi.hoisted(() => ({ configured: true, signOut: vi.fn() }));
vi.mock("@/lib/supabase/env", () => ({
  get supabaseConfigured() {
    return test.configured;
  },
}));
// It has signOut() only, so a route that asked for anything else about a person would fail here.
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { signOut: test.signOut } }) }));

const signOut = () => route.POST(new NextRequest("https://halation.example/auth/sign-out?next=https://evil.example", { method: "POST" }));

beforeEach(() => {
  test.configured = true;
  test.signOut.mockReset().mockResolvedValue({ error: null });
});

it("ends the sign-in the request carries, naming nobody, and opens the join page on our site with a GET", async () => {
  const response = await signOut();
  expect(test.signOut).toHaveBeenCalledExactlyOnceWith();
  expect(response.status).toBe(303);
  expect(response.headers.get("location")).toBe("https://halation.example/join");
});

it("cannot be set off by a link or an image, which only send a GET", () => {
  expect(Object.keys(route)).toEqual(["POST"]);
});

it("still opens the join page for a visitor who is not signed in, and on a copy with no sign-in", async () => {
  test.signOut.mockResolvedValue({ error: new Error("Auth session missing!") });
  expect((await signOut()).headers.get("location")).toBe("https://halation.example/join");

  test.configured = false;
  test.signOut.mockClear();
  expect((await signOut()).headers.get("location")).toBe("https://halation.example/join");
  expect(test.signOut).not.toHaveBeenCalled();
});
