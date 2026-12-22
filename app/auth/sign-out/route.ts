import { NextResponse, type NextRequest } from "next/server";
import { supabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

// POST only, so a link or an image on another site cannot sign someone out.
export async function POST(request: NextRequest) {
  if (supabaseConfigured) {
    const supabase = await createClient();
    await supabase.auth.signOut();
  }
  // 303 tells the browser to load /join with a normal GET.
  return NextResponse.redirect(new URL("/join", request.url), { status: 303 });
}
