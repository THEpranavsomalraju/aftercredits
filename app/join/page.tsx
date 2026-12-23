import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { EmailSignInForm } from "@/components/email-sign-in-form";
import { SignInButton } from "@/components/sign-in-button";
import { APP_NAME } from "@/lib/config";
import { supabaseConfigured } from "@/lib/supabase/env";

export const metadata: Metadata = { title: `Join ${APP_NAME}` };

// The page a signed-out visitor lands on. The invite code and the
// Letterboxd upload are added to this screen in their own tickets.
export default function JoinPage() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-4 py-11">
      <div>
        <p className="text-xl font-bold tracking-tight">{APP_NAME}</p>
        <h1 className="mt-6 text-4xl leading-none font-bold tracking-tight text-balance">
          Bring your films with you
        </h1>
        <p className="mt-4 text-soft">Log, rate, and review films with people who give reasons.</p>
      </div>

      {/* Both read the page address, which is only known per request. */}
      <Suspense fallback={<div className="min-h-20" />}>
        <SignInButton />
        {supabaseConfigured && (
          <>
            <p className="flex items-center gap-3 text-sm text-soft before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">
              or use your email
            </p>
            <EmailSignInForm />
          </>
        )}
      </Suspense>

      <p className="text-sm text-soft">
        We never sell your taste data. You must be 13 or older to join.{" "}
        <Link href="/promises" className="underline decoration-line underline-offset-4 hover:text-ink hover:decoration-ink">
          What you can count on
        </Link>
      </p>

      <p className="text-sm text-soft">
        <Link href="/try" className="tap-room underline decoration-line underline-offset-4 hover:text-ink hover:decoration-ink">
          See your film history first
        </Link>
      </p>
    </main>
  );
}
