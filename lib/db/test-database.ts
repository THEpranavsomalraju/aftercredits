import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "./schema";

// For tests only. A real Postgres that runs inside Node, with our real migrations in it, so "npm run check" needs no
// Go and no keys. The rules inside the database are tested by the Go tests in db/, on the full Postgres.

const migrations = "db/migrations";

export type TestDatabase = Awaited<ReturnType<typeof testDatabase>>;

/** A new, empty database with every table. Making one takes about a second, so share it within a test file. */
export async function testDatabase() {
  const database = await PGlite.create();
  // What Supabase has in place before our first migration runs, and the list of migrations that goose keeps.
  await database.exec("create schema auth; create table auth.users (id uuid primary key); create table goose_db_version (id int);");
  for (const file of (await readdir(migrations)).sort()) {
    const [up] = (await readFile(`${migrations}/${file}`, "utf8")).split("-- +goose Down");
    await database.exec(up);
  }
  return drizzle(database, { schema });
}

/** Adds the account Supabase makes when a person signs up. Their profile, and everything they own, hangs off it. */
export async function addAccount(database: TestDatabase, id: string): Promise<void> {
  await database.$client.query("insert into auth.users (id) values ($1)", [id]);
}
