import { drizzle } from "drizzle-orm/pglite";
import { temporaryDatabase } from "@/db/temporary.mjs";
import * as schema from "./schema";

// For tests only. A real Postgres with our real migrations in it, kept in memory, so "npm run check" needs no keys.
// Point the app's code at it like this:
//
//   const test = vi.hoisted(() => ({}) as { database: TestDatabase });
//   vi.mock("@/lib/db", async (original) => ({
//     ...(await original<typeof import("@/lib/db")>()),
//     databaseConfigured: () => true,
//     getDatabase: () => test.database,
//   }));
//   beforeAll(async () => { test.database = await testDatabase(); });

export type TestDatabase = Awaited<ReturnType<typeof testDatabase>>;

/** A new, empty database with every table. Making one takes about a second, so share it within a test file. */
export async function testDatabase() {
  return drizzle(await temporaryDatabase(), { schema });
}

/** Adds the account Supabase makes when a person signs up. Their profile, and everything they own, hangs off it. */
export async function addAccount(database: TestDatabase, id: string): Promise<void> {
  await database.$client.query("insert into auth.users (id) values ($1)", [id]);
}
