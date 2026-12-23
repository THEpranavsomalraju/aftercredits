import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addAccount, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { openProfile, saveProfile } from "@/lib/profile/saved";
import { afterSignInPath } from "./after-sign-in";

const test = vi.hoisted(() => ({ configured: true, broken: false }) as {
  database: TestDatabase;
  configured: boolean;
  broken: boolean;
});

vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  databaseConfigured: () => test.configured,
  getDatabase: () => {
    if (test.broken) throw new Error("connect ECONNREFUSED");
    return test.database;
  },
}));

const TESS = "11111111-1111-4111-8111-111111111111";

beforeAll(async () => {
  test.database = await testDatabase();
  await addAccount(test.database, TESS);
});

beforeEach(async () => {
  test.configured = true;
  test.broken = false;
  await test.database.$client.query("delete from profiles");
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("where sign-in ends", () => {
  it("is the welcome step for a new person, who now has a row", async () => {
    expect(await afterSignInPath(TESS, "/films?sort=newest")).toBe("/welcome?next=%2Ffilms%3Fsort%3Dnewest");
    expect((await test.database.$client.query("select id from profiles")).rows).toEqual([{ id: TESS }]);
  });

  it("is still the welcome step for a person who left it without finishing", async () => {
    await openProfile(TESS);
    expect(await afterSignInPath(TESS, null)).toBe("/welcome");
  });

  it("is the page they were going to for a person with a username", async () => {
    await saveProfile(TESS, { username: "tess", displayName: "Tess", about: "", link: "", pronouns: "", showCounts: true });
    expect(await afterSignInPath(TESS, "/import")).toBe("/import");
    expect(await afterSignInPath(TESS, null)).toBe("/");
    expect(await afterSignInPath(TESS, "/welcome")).toBe("/");
    expect(await afterSignInPath(TESS, "https://evil.com")).toBe("/");
  });

  it("is the welcome step for everyone where there is no database, because only the browser knows", async () => {
    test.configured = false;
    test.broken = true;
    expect(await afterSignInPath(TESS, "/import")).toBe("/welcome?next=%2Fimport");
  });

  it("lets a person in when the database does not answer", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    test.broken = true;
    expect(await afterSignInPath(TESS, "/import")).toBe("/import");
  });
});
