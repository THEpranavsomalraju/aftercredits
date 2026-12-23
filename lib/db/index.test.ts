import { afterEach, describe, expect, it, vi } from "vitest";
import { databaseConfigured, getDatabase, isAlreadyTaken, logDatabaseFailure } from "./index";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the database connection", () => {
  it("counts as set up only when there is an address", () => {
    vi.stubEnv("DATABASE_URL", undefined);
    expect(databaseConfigured()).toBe(false);
    vi.stubEnv("DATABASE_URL", "");
    expect(databaseConfigured()).toBe(false);
    vi.stubEnv("DATABASE_URL", "postgres://localhost/app");
    expect(databaseConfigured()).toBe(true);
  });

  it("suits a pooler that hands each query to a different connection, and is encrypted", () => {
    vi.stubEnv("DATABASE_URL", "postgres://app:secret@db.example.com:6543/postgres");
    const { options } = getDatabase().$client;
    expect(options).toMatchObject({ prepare: false, max_pipeline: 1, ssl: "require" });
    expect(options.max).toBeLessThanOrEqual(5);
  });
});

describe("a database failure", () => {
  const refused = new Error("Failed query: insert into profiles params: mara", {
    cause: Object.assign(new Error("duplicate key value"), { code: "23505" }),
  });

  it("is told apart from a value someone else already has", () => {
    expect(isAlreadyTaken(refused)).toBe(true);
    expect(isAlreadyTaken(new Error("connection lost"))).toBe(false);
    expect(isAlreadyTaken("nonsense")).toBe(false);
  });

  it("is logged without what the person typed, or the address", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    logDatabaseFailure(refused);
    expect(log).toHaveBeenLastCalledWith("Database failure:", "23505", "duplicate key value");

    logDatabaseFailure(Object.assign(new TypeError("Invalid URL"), { input: "postgres://app:secret@host" }));
    expect(log.mock.calls.flat().join(" ")).not.toContain("secret");
  });
});
