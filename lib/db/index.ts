import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { DATABASE_CONNECT_SECONDS, DATABASE_IDLE_SECONDS, DATABASE_MAX_CONNECTIONS, DATABASE_QUERY_SECONDS } from "@/lib/config";
import * as schema from "./schema";

// The server's own connection to our database. It skips row-level security, so every route that uses it
// checks who is asking first (see "Writing a protected route" in CONTRIBUTING.md).
//
// Drizzle only reads and writes rows here. The tables themselves come from the SQL in db/migrations.

/**
 * False where DATABASE_URL is not set: a laptop without it, GitHub's checks, and any deployed copy that has not
 * been given it yet. What a person makes is then kept in their browser.
 */
export function databaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

let database: ReturnType<typeof openDatabase> | undefined;

/** The database. It connects when the first query runs, and every request on this server shares it. */
export function getDatabase() {
  database ??= openDatabase(process.env.DATABASE_URL ?? "");
  return database;
}

function openDatabase(address: string) {
  const { hostname, searchParams } = new URL(address);
  const onThisMachine = hostname === "localhost" || hostname === "127.0.0.1";

  const connection = postgres(address, {
    // Encrypted everywhere but on your own machine. An address that names its own sslmode keeps it.
    ssl: searchParams.has("sslmode") ? undefined : !onThisMachine && "require",
    max: DATABASE_MAX_CONNECTIONS,
    idle_timeout: DATABASE_IDLE_SECONDS,
    connect_timeout: DATABASE_CONNECT_SECONDS,
    query_timeout: DATABASE_QUERY_SECONDS,
    // Supabase's transaction pooler can hand each query to a different connection. A statement prepared on
    // one is missing on the next, and older versions of the pooler never answer when queries are sent in a row.
    prepare: false,
    max_pipeline: 1,
  });
  return drizzle(connection, { schema });
}

/** Postgres's code for a value that a unique index already holds. */
const UNIQUE_VIOLATION = "23505";

/** True when the database refused a write because someone else already has that value. */
export function isAlreadyTaken(error: unknown): boolean {
  return causeOf(error).code === UNIQUE_VIOLATION;
}

/**
 * Writes a database failure to the server's log. Only the reason is written: the whole error can hold what
 * the person typed, and the address with its password.
 */
export function logDatabaseFailure(error: unknown): void {
  const { code, message } = causeOf(error);
  console.error("Database failure:", code ?? "no code", message);
}

/** Drizzle wraps what Postgres said in an error of its own. */
function causeOf(error: unknown): { code?: unknown; message?: unknown } {
  const cause = error instanceof Error && error.cause ? error.cause : error;
  return cause instanceof Error ? cause : { message: "Unknown" };
}
