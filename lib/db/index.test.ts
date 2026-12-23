import { afterEach, describe, expect, it, vi } from "vitest";
import { DATABASE_RECONNECT_SECONDS } from "@/lib/config";
import { databaseConfigured, getDatabase, isAlreadyTaken, logDatabaseFailure } from "./index";

/** How the driver is set up for one address. Nothing connects until the first query. */
function optionsFor(address: string) {
  Reflect.deleteProperty(globalThis, "halationDatabase");
  vi.stubEnv("DATABASE_URL", address);
  return getDatabase().$client.options;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the database connection", () => {
  it("counts as set up only when there is an address", () => {
    for (const [address, configured] of [[undefined, false], ["", false], ["postgres://localhost/app", true]] as const) {
      vi.stubEnv("DATABASE_URL", address);
      expect(databaseConfigured()).toBe(configured);
    }
  });

  it("suits a pooler that hands each query to a different connection, and tries again soon after an outage", () => {
    const options = optionsFor("postgres://app:secret@db.example.com:6543/postgres");
    expect(options).toMatchObject({ prepare: false, max_pipeline: 1, backoff: DATABASE_RECONNECT_SECONDS });
  });

  it.each([
    ["db.example.com/app", "require"],
    ["db.example.com/app?sslmode=require", "require"],
    ["db.example.com/app?ssl=false", "require"],
    ["db.example.com/app?sslmode=verify-full", "verify-full"],
    // The driver takes the host from the end of the address when there is one there.
    ["localhost/app?host=db.example.com", "require"],
    ["localhost/app", false],
    ["127.0.0.1:5432/app?sslmode=disable", false],
    ["[::1]/app", false],
  ])("to %s has ssl %s", (address, ssl) => {
    expect(optionsFor(`postgres://app:secret@${address}`).ssl).toBe(ssl);
  });

  it.each([
    ["db.example.com/app?sslmode=disable", "DATABASE_URL must be encrypted."],
    ["db.example.com/app?sslmode=allow", "DATABASE_URL must be encrypted."],
    ["db.example.com/app?sslmode=prefer", "DATABASE_URL must be encrypted."],
    ["db.example.com/app?sslmode=", "DATABASE_URL must be encrypted."],
    ["db.example.com:port/app", "DATABASE_URL is not a Postgres address."],
  ])("refuses %s, without repeating the address", (address, reason) => {
    const open = () => optionsFor(`postgres://app:secret@${address}`);
    expect(open).toThrow(reason);
    expect(open).not.toThrow(/secret|example/);
  });

  it("is shared, and outlives a reload of the code", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://localhost/app");
    const before = getDatabase();
    vi.resetModules();
    expect((await import("./index")).getDatabase()).toBe(before);
  });
});

describe("a database failure", () => {
  const failure = (message: string, details: object) =>
    new Error("Failed query: insert into profiles params: mara", { cause: Object.assign(new Error(message), details) });

  it.each([
    [{ code: "23505", constraint_name: "profiles_username_key" }, true],
    [{ code: "23505", constraint: "profiles_username_key" }, true],
    // Another unique index is another problem, and "That username is taken" would be wrong.
    [{ code: "23505", constraint_name: "profiles_pkey" }, false],
    [{ code: "ECONNREFUSED" }, false],
  ])("%o is a taken username: %s", (details, taken) => {
    expect(isAlreadyTaken(failure("refused", details), "profiles_username_key")).toBe(taken);
  });

  it("is logged without what the person typed, or the address", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    logDatabaseFailure(failure("duplicate key value", { code: "23505" }));
    expect(log).toHaveBeenLastCalledWith("Database failure:", "23505", "duplicate key value");
    logDatabaseFailure(failure("connect ECONNREFUSED db.example.com:5432", { code: "ECONNREFUSED" }));
    expect(log).toHaveBeenLastCalledWith("Database failure:", "ECONNREFUSED", "message left out");
  });
});
