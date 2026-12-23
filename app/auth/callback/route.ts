import { NextResponse, type NextRequest } from "next/server";
import { afterSignInPath } from "@/lib/auth/after-sign-in";
import { createClient } from "@/lib/supabase/server";

// Google sends the person back here after they approve the sign-in.
// We swap the one-time code in the link for a session, then send them on.
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");

  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const path = await afterSignInPath(data.user.id, request.nextUrl.searchParams.get("next"));
      return NextResponse.redirect(new URL(path, request.url));
    }
  }

  return NextResponse.redirect(new URL("/join?error=sign-in", request.url));
}
