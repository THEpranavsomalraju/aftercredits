import { beforeEach, expect, it, vi } from "vitest";
import { afterSignInPath } from "./after-sign-in";

const database = vi.hoisted(() => ({ databaseConfigured: vi.fn(), logDatabaseFailure: vi.fn() }));
const profiles = vi.hoisted(() => ({ openProfile: vi.fn() }));
vi.mock("@/lib/db", () => database);
vi.mock("@/lib/profile/saved", () => profiles);

beforeEach(() => {
  database.databaseConfigured.mockReturnValue(true);
  profiles.openProfile.mockReset().mockResolvedValue(null);
});

it("ends on the welcome step until the person has a username, and opens their own profile", async () => {
  expect(await afterSignInPath("tess-id", "/films?sort=newest")).toBe("/welcome?next=%2Ffilms%3Fsort%3Dnewest");
  expect(profiles.openProfile).toHaveBeenCalledExactlyOnceWith("tess-id");
});

it.each([
  ["/import", "/import"],
  [null, "/"],
  ["/welcome", "/"],
  ["https://evil.example", "/"],
])("sends a person with a username who was going to %s to %s", async (next, path) => {
  profiles.openProfile.mockResolvedValue({ username: "tess" });
  expect(await afterSignInPath("tess-id", next)).toBe(path);
});

it("is the welcome step for everyone where there is no database, because only the browser knows", async () => {
  database.databaseConfigured.mockReturnValue(false);
  expect(await afterSignInPath("tess-id", "/import")).toBe("/welcome?next=%2Fimport");
  expect(profiles.openProfile).not.toHaveBeenCalled();
});

it("lets a person in when the database does not answer", async () => {
  profiles.openProfile.mockRejectedValue(new Error("connection lost"));
  expect(await afterSignInPath("tess-id", "/import")).toBe("/import");
  expect(database.logDatabaseFailure).toHaveBeenCalledOnce();
});
