import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { proxy } from "./proxy";

// The part of the sign-in gate that hides the admin routes. Supabase is made up: `signedInAs` is whose session
// the request carries. The rest of the gate is tested in the browser, by "npm run test:account".

const test = vi.hoisted(() => ({ signedInAs: null as string | null }));

vi.mock("@/lib/supabase/env", () => ({ supabaseConfigured: true, supabaseUrl: "https://project.invalid", supabaseKey: "key" }));
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: { getClaims: async () => ({ data: test.signedInAs ? { claims: { sub: test.signedInAs } } : null, error: null }) },
  }),
}));

const MARA = "22222222-2222-4222-8222-222222222222";
const ADA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const ask = (path: string, method = "GET") => proxy(new NextRequest(`http://localhost${path}`, { method }));
/** Where the gate hands the request on to, when it is not the address that was asked for. */
const sentTo = (response: Response) => response.headers.get("x-middleware-rewrite");
const NOWHERE = "http://localhost/_no-such-route";

beforeEach(() => {
  test.signedInAs = MARA;
  vi.stubEnv("ADMIN_USER_IDS", ADA);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the admin routes, at the gate", () => {
  const ADMIN_ADDRESSES = [
    "/api/v1/admin",
    "/api/v1/admin/reports",
    "/api/v1/admin/reports/00000000-0000-4000-8000-000000000001/close",
    "/api/v1/admin/reviews/00000000-0000-4000-8000-000000000001/remove",
    "/api/v1/admin/no-route-has-this-name",
    // A letter spelled as a percent and two digits, which Next reads as the letter when it looks for the route.
    "/api/v1/%61dmin/reports",
    "/api/v1/%61%64%6D%69%6E/reports",
    "/api/v1/%61dmin",
    "/%61pi/v1/admin/reports",
    "/api%2Fv1%2Fadmin/reports",
    "/API/v1/Admin/reports",
    // An address that cannot be read at all.
    "/api/v1/%E0%A4%A/reports",
  ];

  it("hands a signed-in person who is not an admin to an address with no route, whatever the address and the method", async () => {
    for (const address of ADMIN_ADDRESSES) {
      for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"]) {
        expect(sentTo(await ask(address, method)), `${method} ${address}`).toBe(NOWHERE);
      }
    }
  });

  it("does the same for everyone, the admin too, when ADMIN_USER_IDS is not set or empty", async () => {
    test.signedInAs = ADA;
    for (const listed of [undefined, "", " , "]) {
      vi.stubEnv("ADMIN_USER_IDS", listed);
      expect(sentTo(await ask("/api/v1/admin/reports"))).toBe(NOWHERE);
    }
  });

  it("lets an admin through to the route", async () => {
    test.signedInAs = ADA;
    for (const address of ADMIN_ADDRESSES) {
      const response = await ask(address, "POST");
      expect(response.status).toBe(200);
      expect(sentTo(response)).toBeNull();
    }
  });

  it("answers a person who is not signed in as it answers them at every API address", async () => {
    test.signedInAs = null;
    for (const address of ["/api/v1/admin/reports", "/api/v1/admin/no-route-has-this-name", "/api/v1/reports", "/api/v1/no-route-has-this-name"]) {
      const response = await ask(address);
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Sign in first." });
    }
  });

  it("leaves every other address alone, also one that only starts like the admin routes", async () => {
    const others = ["/", "/api/v1/reports", "/api/v1/administrators", "/api/v1/%61dministrators", "/api/v1/me/logs", "/admin", "/films/tmdb-1398%20", "/api/v1/films/tmdb-1398/reviews"];
    for (const address of others) {
      const response = await ask(address);
      expect(response.status, address).toBe(200);
      expect(sentTo(response), address).toBeNull();
    }
  });
});
