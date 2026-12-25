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

/** False on a copy of the site that has no DATABASE_URL. What a person makes is then kept in their browser. */
export function databaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

type Database = ReturnType<typeof openDatabase>;

/** What a transaction hands to its work. Every query made through it is saved together, or none is. */
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** The database, or a transaction on it, for a function that may run on its own or as one step of a larger write. */
export type DatabaseOrTransaction = Database | Transaction;

// Kept on the global object, because while developing every edit loads this file again. The new copy then finds
// the open connections instead of opening more next to them.
const kept = globalThis as { halationDatabase?: Database };

/** The database. It connects when the first query runs, and every request on this server shares it. */
export function getDatabase(): Database {
  return (kept.halationDatabase ??= openDatabase(process.env.DATABASE_URL ?? ""));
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

/**
 * How the connection is encrypted. Only a database on this machine may go without.
 *
 * "require" encrypts, but does NOT check the server's certificate, so it cannot tell our database from someone who
 * put themselves in between. Checking it needs Supabase's own certificate (docs/LATER.md).
 *
 * The errors name no part of the address, because it holds the password.
 */
function encryption(address: string): "require" | "verify-full" | false {
  if (!URL.canParse(address)) throw new Error("DATABASE_URL is not a Postgres address.");
  const { hostname, searchParams } = new URL(address);
  // The driver also reads a host from the end of the address, and that one wins.
  if (["localhost", "127.0.0.1", "[::1]"].includes(hostname) && !searchParams.has("host")) return false;

  const asked = searchParams.get("sslmode") ?? "require";
  if (asked === "require" || asked === "verify-full") return asked;
  throw new Error("DATABASE_URL must be encrypted. Leave sslmode out of it, or use require or verify-full.");
}

/** True when a write was refused because someone else already has that value. `index` is the unique index that says so. */
export function isAlreadyTaken(error: unknown, index: string): boolean {
  const { code, constraint_name, constraint } = causeOf(error);
  // 23505 is Postgres's code for it. The driver says constraint_name, and the one the tests use says constraint.
  return code === "23505" && (constraint_name ?? constraint) === index;
}

/** True when a write was refused by one of a table's own rules. `check` is the name of the check that refused it. */
export function isRefusedByCheck(error: unknown, check: string): boolean {
  const { code, constraint_name, constraint } = causeOf(error);
  // 23514 is Postgres's code for it.
  return code === "23514" && (constraint_name ?? constraint) === check;
}

/**
 * Writes why the database failed to the server's log. Never the whole error, which can hold what the person typed.
 * A failed connection gives its code alone, because its message repeats the address. Postgres's codes have five characters.
 */
export function logDatabaseFailure(error: unknown): void {
  const { code, message } = causeOf(error);
  const hasAddress = code !== undefined && !/^[0-9A-Z]{5}$/.test(code);
  console.error("Database failure:", code ?? "no code", hasAddress ? "message left out" : message);
}

type Cause = { code?: string; message?: string; constraint_name?: string; constraint?: string };

/** Drizzle wraps what Postgres said in an error of its own. */
function causeOf(error: unknown): Cause {
  const cause = error instanceof Error && error.cause ? error.cause : error;
  return cause instanceof Error ? cause : { message: "Unknown" };
}
