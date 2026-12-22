"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { safeNextPath } from "@/lib/auth/paths";
import { createClient } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";

export function SignInButton() {
  const params = useSearchParams();
  const [waiting, setWaiting] = useState(false);
  const [failed, setFailed] = useState(params.get("error") !== null);

  async function signIn() {
    setWaiting(true);
    setFailed(false);

    // After the person approves, Google sends them to our callback,
    // which sends them on to the page they first tried to open.
    const callback = new URL("/auth/callback", window.location.origin);
    callback.searchParams.set("next", safeNextPath(params.get("next")));

    const { error } = await createClient().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: callback.toString() },
    });

    // On success the browser leaves this page, so we only get here on failure.
    if (error) {
      setFailed(true);
      setWaiting(false);
    }
  }

  if (!supabaseConfigured) {
    return (
      <p className="text-sm text-soft">
        Sign-in is not set up on this copy of the app yet. Add the Supabase keys to{" "}
        <code>.env.local</code> to turn it on.
      </p>
    );
  }

  return (
    <div className="grid gap-3">
      {/*
        This button follows Google's sign-in branding rules: their white fill, gray
        edge, and dark text, their own multi-color G, and their spacing around it.
      */}
      <button
        type="button"
        onClick={signIn}
        disabled={waiting}
        aria-busy={waiting}
        className="flex min-h-11 cursor-pointer items-center justify-center gap-2.5 rounded-button bg-google-fill px-3 text-sm leading-5 font-medium text-google-text inset-ring inset-ring-google-line transition-[scale] duration-150 ease-out active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40"
      >
        <GoogleLogo />
        Continue with Google
      </button>
      <p role="alert" className="text-sm text-soft empty:hidden">
        {failed ? "That sign-in did not go through. Try again." : ""}
      </p>
    </div>
  );
}

function GoogleLogo() {
  return (
    <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
