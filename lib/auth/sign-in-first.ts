import { NextResponse } from "next/server";

/**
 * The answer an API route gives a signed-out request. proxy.ts and
 * requireUser() both send it. It never says what was wrong with the session.
 */
export function signInFirst() {
  return NextResponse.json({ error: "Sign in first." }, { status: 401 });
}
