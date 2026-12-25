import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { proxy } from "./proxy";

// The sign-in gate: who is sent where, and the admin routes it hides. Supabase and the database are made up:
// `signedInAs` is whose session the request carries, and `named` is whether the database says they have a username.
// The gate is also tested in the browser, by "npm run test:account".

const test = vi.hoisted(() => ({
  signedInAs: null as string | null,
  /** How the session began, as Supabase writes it into the claims. */
  amr: undefined as unknown,
  named: true as boolean | "no database" | "database down",
  asked: 0,
}));

vi.mock("@/lib/supabase/env", () => ({ supabaseConfigured: true, supabaseUrl: "https://project.invalid", supabaseKey: "key" }));
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: { getClaims: async () => ({ data: test.signedInAs ? { claims: { sub: test.signedInAs, amr: test.amr } } : null, error: null }) },
  }),
}));

vi.mock("@/lib/db", () => ({ databaseConfigured: () => test.named !== "no database", logDatabaseFailure: () => {} }));
vi.mock("@/lib/profile/saved", () => ({
  hasUsername: async () => {
    test.asked++;
    if (typeof test.named === "string") throw new Error("The database did not answer.");
    return test.named;
  },
}));

const MARA = "22222222-2222-4222-8222-222222222222";
const ADA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const ask = (path: string, method = "GET", cookie?: string) =>
  proxy(new NextRequest(`http://localhost${path}`, { method, headers: cookie ? { cookie } : undefined }));
/** Where the gate hands the request on to, when it is not the address that was asked for. */
const sentTo = (response: Response) => response.headers.get("x-middleware-rewrite");
const NOWHERE = "http://localhost/_no-such-route";

/** Where the gate sends the person, as a path on our own site. Null when it sends them nowhere. */
function redirectedTo(response: Response): string | null {
  const location = response.headers.get("location");
  if (!location) return null;
  expect(response.status).toBe(307);
  expect(new URL(location).origin).toBe("http://localhost");
  return new URL(location).pathname + new URL(location).search;
}

beforeEach(() => {
  Object.assign(test, { signedInAs: MARA, amr: undefined, named: true, asked: 0 });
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
    // The admins' screens are hidden the same way.
    "/admin",
    "/admin/appeals",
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
    const others = ["/", "/api/v1/reports", "/api/v1/administrators", "/api/v1/%61dministrators", "/api/v1/me/logs", "/administrators", "/films/tmdb-1398%20", "/api/v1/films/tmdb-1398/reviews"];
    for (const address of others) {
      const response = await ask(address);
      expect(response.status, address).toBe(200);
      expect(sentTo(response), address).toBeNull();
    }
  });
});

describe("a person who is not signed in, at the gate", () => {
  beforeEach(() => {
    test.signedInAs = null;
  });

  it("is sent to the join page from every page that needs an account, which remembers where they were going", async () => {
    expect(redirectedTo(await ask("/profile"))).toBe("/join?next=%2Fprofile");
    expect(redirectedTo(await ask("/films?sort=newest"))).toBe("/join?next=%2Ffilms%3Fsort%3Dnewest");
    expect(redirectedTo(await ask("/welcome?next=%2Ffilms"))).toBe("/join?next=%2Fwelcome%3Fnext%3D%252Ffilms");
    expect(test.asked).toBe(0);
  });

  it("is handed the home page written for a first visitor at /, which search engines may list (#261)", async () => {
    for (const [address, page] of [
      ["/", "/visitor/home"],
      ["/?from=a-friend", "/visitor/home?from=a-friend"],
    ]) {
      for (const method of ["GET", "HEAD"]) {
        const response = await ask(address, method);
        expect(redirectedTo(response), address).toBeNull();
        expect(sentTo(response), address).toBe(`http://localhost${page}`);
        expect(response.headers.get("x-robots-tag"), address).toBeNull();
      }
    }
    expect(test.asked).toBe(0);
  });

  it("can only read the home page: anything sent to / is sent to sign in", async () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const response = await ask("/", method);
      expect(sentTo(response), method).toBeNull();
      expect(redirectedTo(response), method).toBe("/join");
    }
  });

  it("answers the visitor's pages asked for by name as if nothing were there, signed in or not", async () => {
    for (const signedInAs of [null, MARA]) {
      test.signedInAs = signedInAs;
      for (const address of ["/visitor", "/visitor/home", "/visitor/people/mara"]) {
        expect(sentTo(await ask(address)), address).toBe(NOWHERE);
      }
    }
  });

  it("is handed the public version of a person's page and of one of their lists, at the address they asked for", async () => {
    const handed: [string, string][] = [
      ["/@mara", "/visitor/people/mara"],
      ["/people/mara", "/visitor/people/mara"],
      ["/@mara/lists/00000000-0000-4000-8000-000000000001", "/visitor/people/mara/lists/00000000-0000-4000-8000-000000000001"],
      ["/people/mara/lists/00000000-0000-4000-8000-000000000001", "/visitor/people/mara/lists/00000000-0000-4000-8000-000000000001"],
      // A username nobody has is handed over too: the page says so, the same way for every one.
      ["/@nobody_has_this", "/visitor/people/nobody_has_this"],
      ["/@mara?utm=x", "/visitor/people/mara?utm=x"],
    ];
    for (const [address, page] of handed) {
      for (const method of ["GET", "HEAD"]) {
        const response = await ask(address, method);
        expect(redirectedTo(response), address).toBeNull();
        expect(sentTo(response), address).toBe(`http://localhost${page}`);
        // Search engines are asked not to list it.
        expect(response.headers.get("x-robots-tag")).toBe("noindex");
      }
    }
    expect(test.asked).toBe(0);
  });

  it("is still sent to sign in from everything else under a person, and comes back to it", async () => {
    expect(redirectedTo(await ask("/@mara/log"))).toBe("/join?next=%2F%40mara%2Flog");
    expect(redirectedTo(await ask("/@mara/log?year=2025"))).toBe("/join?next=%2F%40mara%2Flog%3Fyear%3D2025");
    expect(redirectedTo(await ask("/@mara/shared"))).toBe("/join?next=%2F%40mara%2Fshared");
    expect(redirectedTo(await ask("/people/mara/log"))).toBe("/join?next=%2Fpeople%2Fmara%2Flog");
    expect(redirectedTo(await ask("/people/mara/shared?page=2"))).toBe("/join?next=%2Fpeople%2Fmara%2Fshared%3Fpage%3D2");
    expect(redirectedTo(await ask("/@mara/lists"))).toBe("/join?next=%2F%40mara%2Flists");
    expect(redirectedTo(await ask("/@mara/lists/1/films"))).toBe("/join?next=%2F%40mara%2Flists%2F1%2Ffilms");
    expect(redirectedTo(await ask("/people"))).toBe("/join?next=%2Fpeople");
    expect(redirectedTo(await ask("/profile/following"))).toBe("/join?next=%2Fprofile%2Ffollowing");
    expect(redirectedTo(await ask("/reviews/00000000-0000-4000-8000-000000000001"))).toBe("/join?next=%2Freviews%2F00000000-0000-4000-8000-000000000001");
    expect(redirectedTo(await ask("/films/tmdb-1398"))).toBe("/join?next=%2Ffilms%2Ftmdb-1398");
  });

  it("can only read a person's page: anything sent to that address is refused, and so is every route about a person", async () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const response = await ask("/@mara", method);
      expect(sentTo(response), method).toBeNull();
      expect(redirectedTo(response), method).toBe("/join?next=%2F%40mara");
    }
    for (const address of ["/api/v1/people/mara", "/api/v1/people/mara/logs", "/api/v1/people/mara/reviews", "/api/v1/people/mara/lists", "/api/v1/people/mara/shared", "/api/v1/people/mara/follow"]) {
      const response = await ask(address);
      expect(response.status, address).toBe(401);
    }
  });

  it("opens the pages anyone may open", async () => {
    for (const address of ["/join", "/try", "/promises", "/auth/callback", "/auth/sign-out"]) {
      const response = await ask(address);
      expect(response.status, address).toBe(200);
      expect(redirectedTo(response), address).toBeNull();
    }
  });
});

describe("a signed-in person, at /", () => {
  it("gets their own home page, never the first visitor's", async () => {
    const response = await ask("/");
    expect(response.status).toBe(200);
    expect(sentTo(response)).toBeNull();
    expect(redirectedTo(response)).toBeNull();
  });
});

describe("the welcome step, at the gate", () => {
  const cookieOf = (response: Response) => response.headers.get("set-cookie") ?? "";

  it("sends a signed-in person with no username to the welcome step, keeping the page they were going to", async () => {
    test.named = false;
    expect(redirectedTo(await ask("/"))).toBe("/welcome");
    expect(redirectedTo(await ask("/profile"))).toBe("/welcome?next=%2Fprofile");
    expect(redirectedTo(await ask("/films?sort=newest", "HEAD"))).toBe("/welcome?next=%2Ffilms%3Fsort%3Dnewest");
  });

  it("leaves them at the welcome step, and at every page anyone may open", async () => {
    test.named = false;
    for (const address of ["/welcome", "/welcome?next=%2Ffilms", "/promises", "/auth/sign-out"]) {
      const response = await ask(address);
      expect(response.status, address).toBe(200);
      expect(redirectedTo(response), address).toBeNull();
      expect(cookieOf(response), address).toBe("");
    }
  });

  it("never holds up what a page sends: an API route, a server action, or anything that is not a request to open a page", async () => {
    test.named = false;
    for (const [address, method] of [["/api/v1/me/profile", "GET"], ["/api/v1/me/profile/skip", "POST"], ["/welcome", "POST"], ["/", "POST"]]) {
      const response = await ask(address, method);
      expect(response.status, address).toBe(200);
      expect(redirectedTo(response), address).toBeNull();
    }
    expect(test.asked).toBe(0);
  });

  it("sends a signed-in person who has a username on from the welcome step, and from the join page", async () => {
    expect(redirectedTo(await ask("/welcome"))).toBe("/");
    expect(redirectedTo(await ask("/welcome?next=%2Ffilms%3Fsort%3Dnewest"))).toBe("/films?sort=newest");
    // Never to another website, and never back to the welcome step.
    expect(redirectedTo(await ask("/welcome?next=%2F%2Fexample.com"))).toBe("/");
    expect(redirectedTo(await ask("/welcome?next=%2Fwelcome"))).toBe("/");
    expect(redirectedTo(await ask("/join"))).toBe("/");
    expect(redirectedTo(await ask("/try"))).toBe("/import");
  });

  it("asks the database once for a person who has a username, and remembers the answer in a cookie that names them", async () => {
    const first = await ask("/films");
    expect(first.status).toBe(200);
    expect(cookieOf(first)).toMatch(new RegExp(`^has-username=${MARA}; .*HttpOnly`));
    expect(test.asked).toBe(1);

    const cookie = `has-username=${MARA}`;
    const second = await ask("/films", "GET", cookie);
    expect(second.status).toBe(200);
    expect(cookieOf(second)).toBe("");
    expect(redirectedTo(await ask("/welcome", "GET", cookie))).toBe("/");
    expect(test.asked).toBe(1);
  });

  it("does not believe a cookie that names someone else", async () => {
    test.named = false;
    expect(redirectedTo(await ask("/", "GET", `has-username=${ADA}`))).toBe("/welcome");
    expect(test.asked).toBe(1);
  });

  it("moves nobody when there is no database, or it does not answer", async () => {
    for (const named of ["no database", "database down"] as const) {
      test.named = named;
      for (const address of ["/", "/profile", "/welcome"]) {
        const response = await ask(address);
        expect(response.status, `${named} ${address}`).toBe(200);
        expect(redirectedTo(response), `${named} ${address}`).toBeNull();
        expect(cookieOf(response), `${named} ${address}`).toBe("");
      }
    }
  });
});

describe("a person's page, at the gate", () => {
  it("is left alone for a signed-in person, who gets the whole page as before", async () => {
    for (const address of ["/@mara", "/people/mara", "/@mara/lists/00000000-0000-4000-8000-000000000001", "/@mara/log", "/@mara/shared"]) {
      const response = await ask(address);
      expect(response.status, address).toBe(200);
      expect(sentTo(response), address).toBeNull();
      expect(redirectedTo(response), address).toBeNull();
      expect(response.headers.get("x-robots-tag"), address).toBeNull();
    }
  });

  it("still sends a signed-in person with no username to the welcome step first", async () => {
    test.named = false;
    expect(redirectedTo(await ask("/@mara"))).toBe("/welcome?next=%2F%40mara");
  });

  it("answers anyone who asks for the visitors' pages by name as if nothing were there", async () => {
    for (const signedInAs of [null, MARA, ADA]) {
      test.signedInAs = signedInAs;
      for (const address of ["/visitor", "/visitor/people/mara", "/visitor/people/mara/lists/00000000-0000-4000-8000-000000000001"]) {
        for (const method of ["GET", "POST"]) expect(sentTo(await ask(address, method)), address).toBe(NOWHERE);
      }
    }
  });
});

describe("“Set a new password”, at the gate (#340)", () => {
  const now = () => Math.floor(Date.now() / 1000);

  it("opens for a sign-in that began from the emailed link, with or without a username", async () => {
    test.amr = [{ method: "otp", timestamp: now() }];
    for (const named of [true, false]) {
      test.named = named;
      const response = await ask("/join/new-password?next=%2Ffilms");
      expect(response.status).toBe(200);
      expect(redirectedTo(response)).toBeNull();
    }
  });

  it("sends a person who is simply signed in to Account, which asks for the current password", async () => {
    for (const amr of [undefined, [{ method: "password", timestamp: now() }], [{ method: "oauth", timestamp: now() }], [{ method: "otp", timestamp: now() - 24 * 60 * 60 }]]) {
      test.amr = amr;
      expect(redirectedTo(await ask("/join/new-password"))).toBe("/profile/account");
    }
  });

  it("sends a person who is not signed in to the join page", async () => {
    test.signedInAs = null;
    expect(redirectedTo(await ask("/join/new-password"))).toBe("/join");
  });

  it("opens the same screen saying a link has expired for anyone", async () => {
    for (const signedInAs of [null, MARA]) {
      test.signedInAs = signedInAs;
      const response = await ask("/join/new-password?link=expired");
      expect(response.status).toBe(200);
      expect(redirectedTo(response)).toBeNull();
    }
  });
});
