import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

// A real Postgres that runs inside Node and lives only as long as the program that made it. It needs no Go,
// no Docker and no keys, and never touches Supabase. The app's tests and db/pull-types.mjs use it.
// The rules inside the database are tested by the Go tests next to this file, on the full Postgres.

const migrations = new URL("migrations/", import.meta.url);

// What Supabase and goose have in place before our first migration runs. The same stand-ins as in postgres_test.go.
const beforeMigrations = `
  create schema auth;
  create table auth.users (id uuid primary key);
  create table goose_db_version (id integer primary key);
`;

/**
 * A temporary database with every migration in it. It is kept in memory, or in `folder` when one is given.
 * @param {string} [folder]
 */
export async function temporaryDatabase(folder) {
  const database = await PGlite.create(folder);
  await database.exec(beforeMigrations);
  for (const file of (await readdir(migrations)).sort()) {
    await database.exec(upPart(await readFile(new URL(file, migrations), "utf8")));
  }
  return database;
}

/**
 * The part of a migration that makes the change, without the part that undoes it.
 * @param {string} sql
 */
function upPart(sql) {
  return sql.split("-- +goose Down")[0];
}
