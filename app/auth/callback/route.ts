import { NextResponse, type NextRequest } from "next/server";
import { afterSignInPath } from "@/lib/auth/paths";
import { createClient } from "@/lib/supabase/server";

// Google sends the person back here after they approve the sign-in.
// We swap the one-time code in the link for a session, then send them on.
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  // By way of the welcome step, which a person with a profile passes straight through.
  const next = afterSignInPath(request.nextUrl.searchParams.get("next"));

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, request.url));
  }

  return NextResponse.redirect(new URL("/join?error=sign-in", request.url));
}
