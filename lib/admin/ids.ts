import { z } from "zod";

// Who is an admin. The database has no column or table that says so yet, so the list is the ADMIN_USER_IDS
// variable on the server: Supabase user ids with commas between them. See .env.example.
//
// With the variable missing or empty nobody is an admin, and every address under /api/v1/admin and /admin is a 404.
// Nothing but this file reads the variable. proxy.ts and requireAdmin() (lib/admin/session.ts) both ask it.

/** Every admin route's address starts with this. */
export const ADMIN_API_PATH = "/api/v1/admin";
/** And every admin screen's address starts with this (app/(app)/admin). */
export const ADMIN_PAGES_PATH = "/admin";

/**
 * True for an address the admin routes or the admin screens live under. "/api/v1/administrators" is not one.
 *
 * An address can spell a letter as a percent and two digits, and Next reads "/api/v1/%61dmin" as "/api/v1/admin"
 * when it looks for the route. So the address is read here both as it was sent and as Next will read it. Capitals
 * count as well: no route has them, and treating them alike costs nothing. An address that cannot be read at all
 * is taken for an admin one, which sends anyone but an admin to the page for a missing address.
 */
export function isAdminPath(pathname: string): boolean {
  let asNextReadsIt: string;
  try {
    asNextReadsIt = decodeURIComponent(pathname);
  } catch {
    return true;
  }
  return [pathname, asNextReadsIt].some((path) => {
    const plain = path.toLowerCase();
    return [ADMIN_API_PATH, ADMIN_PAGES_PATH].some((under) => plain === under || plain.startsWith(`${under}/`));
  });
}

const idSchema = z.uuid().toLowerCase();

/** The ids in a list like ADMIN_USER_IDS. Anything in it that is not a user id is left out, and so lets nobody in. */
export function adminIds(listed: string | undefined): ReadonlySet<string> {
  const ids = (listed ?? "").split(",").map((id) => idSchema.safeParse(id.trim()));
  return new Set(ids.flatMap((id) => (id.success ? [id.data] : [])));
}

/** True when this Supabase user id is on the server's list of admins. The list is read each time it is asked. */
export function isAdmin(userId: string | null | undefined): boolean {
  return typeof userId === "string" && adminIds(process.env.ADMIN_USER_IDS).has(userId.toLowerCase());
}
