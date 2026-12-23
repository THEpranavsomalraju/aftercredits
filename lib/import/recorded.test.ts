import { beforeAll, describe, expect, it, vi } from "vitest";
import { addAccount, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { hasRecordedImport } from "./recorded";

// Against a real Postgres with our real migrations in it. Tess has imported, and Mara has not.

const test = vi.hoisted(() => ({}) as { database: TestDatabase });
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  getDatabase: () => test.database,
}));

const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";

beforeAll(async () => {
  test.database = await testDatabase();
  for (const person of [TESS, MARA]) {
    await addAccount(test.database, person);
    await test.database.$client.query("insert into profiles (id) values ($1)", [person]);
  }
});

describe("whether the account has an import on record", () => {
  it("is false before a person's first import, and true after it, for that person only", async () => {
    expect(await hasRecordedImport(TESS)).toBe(false);
    await test.database.$client.query("insert into imports (user_id, status) values ($1, 'done')", [TESS]);
    expect(await hasRecordedImport(TESS)).toBe(true);
    expect(await hasRecordedImport(MARA)).toBe(false);
  });
});
