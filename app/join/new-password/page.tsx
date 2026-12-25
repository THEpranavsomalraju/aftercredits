import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { buttonClass } from "@/components/button";
import { ForgotPasswordForm } from "@/components/forgot-password-form";
import { NewPasswordForm } from "@/components/new-password-form";
import { NO_PASSWORD_TO_SET, RESET_LINK_EXPIRED } from "@/lib/auth/password-lines";
import { EXPIRED_LINK_PARAM, joinAddress, safeNextPath } from "@/lib/auth/paths";
import { hasPassword, isRecovering } from "@/lib/auth/recovery";
import { sessionClaims } from "@/lib/auth/session";
import { APP_NAME } from "@/lib/config";

export const metadata: Metadata = { title: "Set a new password" };

const quietLink = "tap-room underline decoration-line underline-offset-4 hover:text-ink hover:decoration-ink";

type Asked = PageProps<"/join/new-password">["searchParams"];

// Where the link in a "forgot password" email ends (app/auth/recover). It has the look of the join page.
export default function NewPasswordPage({ searchParams }: PageProps<"/join/new-password">) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-4 py-11">
      <div>
        <p className="text-xl font-bold tracking-tight">{APP_NAME}</p>
        <h1 className="mt-6 text-3xl leading-tight font-bold tracking-tight text-balance">Set a new password</h1>
      </div>
      {/* Who is asking, and with what link, is only known per request. */}
      <Suspense fallback={<div className="min-h-40" />}>
        <Screen searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

/**
 * One of three things, and for anyone else nothing: the sign-in gate (proxy.ts) has already sent them on, and
 * this is the second check. The form itself decides nothing. The action behind it asks the same questions again.
 */
async function Screen({ searchParams }: { searchParams: Asked }) {
  const asked = await searchParams;
  const next = safeNextPath(typeof asked.next === "string" ? asked.next : null);

  // A link Supabase refused. Said to anyone who opens this address, so it says nothing about any account.
  if (asked[EXPIRED_LINK_PARAM] !== undefined) {
    return (
      <>
        <p className="text-pretty text-soft">{RESET_LINK_EXPIRED}</p>
        <ForgotPasswordForm next={next} />
        <p className="text-sm text-soft">
          <Link href={joinAddress(next)} className={quietLink}>
            Back to sign in
          </Link>
        </p>
      </>
    );
  }

  const claims = await sessionClaims();
  if (!claims) redirect(joinAddress(next));
  // Simply signed in: the way to a new password is Account, which asks for the current one.
  if (!isRecovering(claims)) redirect("/profile/account");

  // Only reached through the link, so only the person who reads the account's email is told this.
  if (!hasPassword(claims)) {
    return (
      <>
        <p className="text-pretty text-soft">{NO_PASSWORD_TO_SET} You’re signed in.</p>
        <Link href="/" className={buttonClass("quiet")}>
          Continue
        </Link>
      </>
    );
  }

  return <NewPasswordForm next={next} />;
}
