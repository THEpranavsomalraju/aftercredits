import { inspect } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DATABASE_RECONNECT_SECONDS } from "@/lib/config";
import { databaseConfigured, isAlreadyTaken, logDatabaseFailure } from "./index";

/** The file as a server that has just started sees it, with no connection yet. */
async function freshCopy() {
  vi.resetModules();
  return import("./index");
}

/** The driver, set up for one address. Nothing connects until the first query. */
async function connectionTo(address: string) {
  vi.stubEnv("DATABASE_URL", address);
  return (await freshCopy()).getDatabase().$client;
}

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

  it("suits a pooler that hands each query to a different connection, and tries again soon after an outage", async () => {
    const { options } = await connectionTo("postgres://app:secret@db.example.com:6543/postgres");
    expect(options).toMatchObject({ prepare: false, max_pipeline: 1, backoff: DATABASE_RECONNECT_SECONDS });
    expect(options.max).toBeLessThanOrEqual(5);
    expect(DATABASE_RECONNECT_SECONDS).toBeLessThanOrEqual(1);
  });

  it("is always encrypted to another machine", async () => {
    for (const [end, ssl] of [
      ["", "require"],
      ["?sslmode=require", "require"],
      ["?ssl=false", "require"],
      ["?sslmode=verify-full", "verify-full"],
    ]) {
      expect((await connectionTo(`postgres://app:secret@db.example.com/postgres${end}`)).options.ssl, end).toBe(ssl);
    }
    // The driver takes the host from the end of the address when there is one there.
    expect((await connectionTo("postgres://app:secret@localhost/postgres?host=db.example.com")).options.ssl).toBe("require");
  });

  it.each(["disable", "allow", "prefer", "nonsense", ""])("refuses sslmode=%s to another machine, without the address", async (mode) => {
    const refused = connectionTo(`postgres://app:secret@db.example.com/postgres?sslmode=${mode}`);
    await expect(refused).rejects.toThrow("DATABASE_URL must be encrypted");
    await expect(refused).rejects.not.toThrow(/secret|example/);
  });

  it("does not need encryption on this machine", async () => {
    for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
      expect((await connectionTo(`postgres://postgres@${host}:5432/postgres?sslmode=disable`)).options.ssl, host).toBe(false);
    }
  });

  it("refuses an address it cannot read, without repeating it", async () => {
    const refused = await connectionTo("postgres://app:sec/ret@db.example.com:port/postgres").catch((error: Error) => error);
    expect(inspect(refused)).toContain("DATABASE_URL is not a Postgres address.");
    expect(inspect(refused)).not.toMatch(/sec\/ret|example/);
  });

  it("is shared, and while developing it outlives a reload of the code", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://localhost/app");
    vi.stubEnv("NODE_ENV", "development");
    const before = (await freshCopy()).getDatabase();
    const { getDatabase } = await freshCopy();
    expect(getDatabase()).toBe(before);
    vi.stubEnv("NODE_ENV", "production");
    expect(getDatabase()).not.toBe(before);
    expect(getDatabase()).toBe(getDatabase());
  });
});

describe("a database failure", () => {
  const clash = (index: object) =>
    new Error("Failed query: insert into profiles params: mara", {
      cause: Object.assign(new Error("duplicate key value"), { code: "23505", ...index }),
    });
  const refused = clash({ constraint_name: "profiles_username_key" });

  it("is told apart from a value someone else already has", () => {
    expect(isAlreadyTaken(refused, "profiles_username_key")).toBe(true);
    expect(isAlreadyTaken(clash({ constraint: "profiles_username_key" }), "profiles_username_key")).toBe(true);
    // Another unique index is another problem, and "That username is taken" would be wrong.
    expect(isAlreadyTaken(clash({ constraint_name: "profiles_pkey" }), "profiles_username_key")).toBe(false);
    expect(isAlreadyTaken(new Error("connection lost"), "profiles_username_key")).toBe(false);
    expect(isAlreadyTaken("nonsense", "profiles_username_key")).toBe(false);
  });

  it("is logged without what the person typed, or the address", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    logDatabaseFailure(refused);
    expect(log).toHaveBeenLastCalledWith("Database failure:", "23505", "duplicate key value");

    logDatabaseFailure(Object.assign(new Error("connect ECONNREFUSED db.example.com:5432"), { code: "ECONNREFUSED" }));
    expect(log).toHaveBeenLastCalledWith("Database failure:", "ECONNREFUSED");
  });
});
