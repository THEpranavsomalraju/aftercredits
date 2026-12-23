import "server-only";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { requireUser, type SignedInUser } from "@/lib/auth/session";
import { isAdmin } from "./ids";

/**
 * The signed-in admin. Every route under /api/v1/admin starts with this line, before it reads anything that
 * was sent:
 *
 *   const admin = await requireAdmin();
 *
 * Anyone else gets a 404, signed in or not. This is the check that counts: it asks Supabase's server who is
 * making this request, and reads the list of admins, every time. The id is never one that was sent.
 *
 * proxy.ts turns the same people away earlier, with the very page an address with no route gets, so in practice
 * nobody but an admin reaches this line. It stays, because a route must never trust that something ran before it.
 */
export async function requireAdmin(): Promise<SignedInUser> {
  // Never worked out while the site is built: a GET route that reads nothing from its request would be, and its
  // answer kept for everyone. This waits for a real request.
  await connection();
  const user = await requireUser();
  if (user instanceof Response || !isAdmin(user.id)) notFound();
  return user;
}
