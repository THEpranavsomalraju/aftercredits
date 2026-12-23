import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import {
  DATABASE_CONNECT_SECONDS,
  DATABASE_IDLE_SECONDS,
  DATABASE_MAX_CONNECTIONS,
  DATABASE_QUERY_SECONDS,
  DATABASE_RECONNECT_SECONDS,
} from "@/lib/config";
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

type Database = ReturnType<typeof openDatabase>;

let database: Database | undefined;

// While developing, every edit loads this file again. The connections live on the global object there, so the
// new copy finds the old ones instead of opening more next to them.
const kept = globalThis as { developmentDatabase?: Database };

/** The database. It connects when the first query runs, and every request on this server shares it. */
export function getDatabase(): Database {
  if (process.env.NODE_ENV === "development") {
    return (kept.developmentDatabase ??= openDatabase(process.env.DATABASE_URL ?? ""));
  }
  return (database ??= openDatabase(process.env.DATABASE_URL ?? ""));
}

function openDatabase(address: string) {
  const connection = postgres(address, {
    ssl: encryption(address),
    max: DATABASE_MAX_CONNECTIONS,
    idle_timeout: DATABASE_IDLE_SECONDS,
    connect_timeout: DATABASE_CONNECT_SECONDS,
    query_timeout: DATABASE_QUERY_SECONDS,
    backoff: DATABASE_RECONNECT_SECONDS,
    // Supabase's transaction pooler can hand each query to a different connection. A statement prepared on
    // one is missing on the next, and older versions of the pooler never answer when queries are sent in a row.
    prepare: false,
    max_pipeline: 1,
  });
  return drizzle(connection, { schema });
}

const THIS_MACHINE = ["localhost", "127.0.0.1", "[::1]"];

/**
 * How the connection is encrypted. To a database on this machine it does not have to be. To any other it always
 * is, and an address that asks for less is refused.
 *
 * "require" encrypts, but does NOT check the server's certificate, so it cannot tell our database from someone
 * who put themselves in between. Supabase signs with a certificate of its own, which we do not check yet
 * (docs/LATER.md). An address with sslmode=verify-full is checked against the certificates this machine trusts.
 *
 * The errors here name no part of the address, because it holds the password.
 */
function encryption(address: string): "require" | "verify-full" | false {
  if (!URL.canParse(address)) throw new Error("DATABASE_URL is not a Postgres address.");
  const { hostname, searchParams } = new URL(address);
  // The driver also reads a host from the end of the address, and that one wins.
  if (THIS_MACHINE.includes(hostname) && !searchParams.has("host")) return false;

  const asked = searchParams.get("sslmode") ?? "require";
  if (asked === "require" || asked === "verify-full") return asked;
  throw new Error("DATABASE_URL must be encrypted. Leave sslmode out of it, or use require or verify-full.");
}

/** Postgres's code for a value that a unique index already holds. */
const UNIQUE_VIOLATION = "23505";

/** True when the database refused a write because someone else already has that value. `index` is the unique index that says so. */
export function isAlreadyTaken(error: unknown, index: string): boolean {
  const { code, constraint_name, constraint } = causeOf(error);
  // The driver calls it constraint_name. The temporary database the tests use calls it constraint.
  return code === UNIQUE_VIOLATION && (constraint_name ?? constraint) === index;
}

/**
 * Writes a database failure to the server's log. Only the reason is written: the whole error can hold what
 * the person typed. A connection that failed gives its code alone, because its message repeats the address.
 */
export function logDatabaseFailure(error: unknown): void {
  const { code, message } = causeOf(error);
  const fromPostgres = typeof code === "string" && /^[0-9A-Z]{5}$/.test(code);
  if (code === undefined || fromPostgres) console.error("Database failure:", code ?? "no code", message);
  else console.error("Database failure:", code);
}

type Cause = { code?: unknown; message?: unknown; constraint_name?: unknown; constraint?: unknown };

/** Drizzle wraps what Postgres said in an error of its own. */
function causeOf(error: unknown): Cause {
  const cause = error instanceof Error && error.cause ? error.cause : error;
  return cause instanceof Error ? cause : { message: "Unknown" };
}
