import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { EmailSignInForm } from "@/components/email-sign-in-form";
import { SignInButton } from "@/components/sign-in-button";
import { APP_NAME, MINIMUM_AGE } from "@/lib/config";
import { supabaseConfigured } from "@/lib/supabase/env";

export const metadata: Metadata = { title: `Join ${APP_NAME}` };

const quietLink = "tap-room underline decoration-line underline-offset-4 hover:text-ink hover:decoration-ink";

// The page a signed-out visitor lands on. The invite code and the
// Letterboxd upload are added to this screen in their own tickets.
export default function JoinPage() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-4 py-11">
      <div>
        <p className="text-xl font-bold tracking-tight">{APP_NAME}</p>
        <h1 className="mt-6 text-3xl leading-tight font-bold tracking-tight text-balance">
          {/* Each question keeps to its own line or lines, so the break never falls inside "going for". */}
          <span className="block">What was the film going for?</span>
          <span className="block">Did it get there?</span>
        </h1>
        <p className="mt-4 text-pretty text-soft">Reviews here answer that. No popularity contest, no ads.</p>
      </div>

      {/* Both read the page address, which is only known per request. */}
      <Suspense fallback={<div className="min-h-20" />}>
        <SignInButton />
        {supabaseConfigured && (
          <>
            <p className="flex items-center gap-3 text-sm text-soft before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">
              or
            </p>
            <EmailSignInForm />
          </>
        )}
      </Suspense>

      <p className="text-sm text-soft">
        Your taste data is never sold. You need to be {MINIMUM_AGE} or older to join.
      </p>

      <ul className="flex flex-wrap gap-x-5 gap-y-3 text-sm text-soft">
        <li>
          <Link href="/promises" className={quietLink}>
            What you can count on
          </Link>
        </li>
        <li>
          <Link href="/privacy" className={quietLink}>
            Privacy
          </Link>
        </li>
        <li>
          <Link href="/terms" className={quietLink}>
            Terms
          </Link>
        </li>
      </ul>

      <p className="text-sm text-soft">
        <Link href="/try" className={quietLink}>
          See your film history first
        </Link>
      </p>
    </main>
  );
}
