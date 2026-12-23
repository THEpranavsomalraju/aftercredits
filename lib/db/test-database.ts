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

/** What a made-up film has, beyond its title. All of it may be left out. */
type TestFilm = { title?: string; year?: number; directors?: string[]; posterPath?: string; accent?: string };

/** Adds a made-up film that TMDB would know by `tmdbId`, with its directors in billing order. Gives the row's id. */
export async function addFilm(database: TestDatabase, tmdbId: number, film: TestFilm = {}): Promise<string> {
  const { rows } = await database.$client.query<{ id: string }>(
    "insert into films (tmdb_id, title, year, poster_path, accent_hex) values ($1, $2, $3, $4, $5) returning id",
    [tmdbId, film.title ?? `Made-up film ${tmdbId}`, film.year ?? null, film.posterPath ?? null, film.accent ?? null],
  );
  const [{ id }] = rows;
  for (const [position, name] of (film.directors ?? []).entries()) {
    await database.$client.query("insert into people_credits (film_id, role, position, name) values ($1, 'director', $2, $3)", [id, position, name]);
  }
  return id;
}
