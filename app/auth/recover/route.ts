import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { EXPIRED_LINK_PARAM, NEW_PASSWORD_PATH, safeNextPath } from "@/lib/auth/paths";
import { overLimit } from "@/lib/limits";
import { createClient } from "@/lib/supabase/server";

/** The one-time token in the link. Supabase decides whether it is good: this only keeps a novel out. */
const tokenSchema = z.string().min(1).max(500);

// The link in a "forgot password" email comes back here. Supabase checks its one-time token and, when it is
// good, signs the person in. That sign-in is marked as begun from an email (lib/auth/recovery.ts), which is what
// lets "Set a new password" take a password without the old one. A token that is refused, or missing, opens the
// same screen saying the link has expired.
export async function GET(request: NextRequest) {
  // Counted against the network address, because nobody is signed in yet. The join page says the sign-in failed.
  const wait = await overLimit("sign-in", null);
  if (wait !== null) {
    return NextResponse.redirect(new URL("/join?error=too-many", request.url), { headers: { "Retry-After": String(wait) } });
  }

  // Only a path on our own site is carried on.
  const next = safeNextPath(request.nextUrl.searchParams.get("next"));
  const screen = new URL(NEW_PASSWORD_PATH, request.url);
  if (next !== "/") screen.searchParams.set("next", next);

  const token = tokenSchema.safeParse(request.nextUrl.searchParams.get("token_hash"));
  if (token.success) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ type: "recovery", token_hash: token.data });
    if (!error) return NextResponse.redirect(screen);
  }

  screen.searchParams.set(EXPIRED_LINK_PARAM, "expired");
  return NextResponse.redirect(screen);
}
