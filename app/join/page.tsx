import type { Metadata } from "next";
import { Suspense } from "react";
import { SignInButtons } from "@/components/sign-in-buttons";
import { APP_NAME } from "@/lib/config";

export const metadata: Metadata = { title: `Join ${APP_NAME}` };

// The only page a signed-out visitor can see. The invite code and the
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

      {/* The buttons read the page address, which is only known per request. */}
      <Suspense fallback={<div className="min-h-32" />}>
        <SignInButtons />
      </Suspense>

      <p className="text-sm text-soft">
        We never sell your taste data. You must be 13 or older to join.
      </p>
    </main>
  );
}
