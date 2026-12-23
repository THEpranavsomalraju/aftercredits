"use client";

import type { Route } from "next";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ProfileForm } from "@/components/profile-form";
import { afterWelcomePath } from "@/lib/auth/paths";
import { APP_NAME } from "@/lib/config";
import { hasHeldFile } from "@/lib/import/held-store";
import { useProfileDetails } from "@/lib/profile/use-profile";

const pageClass = "mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-4 py-11";
const quietLink =
  "flex min-h-11 items-center rounded-xs text-sm text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink";

/**
 * The welcome step: one screen where a new person chooses a username and a name, or leaves
 * it for later. Sign-in ends here (see afterSignInPath), with the page the person was going
 * to in `next`. Where each way out leads is decided in one place, afterWelcomePath.
 *
 * - Someone who already has a profile is sent straight on to `next`.
 * - This step only looks at a file held from the public screen (/try). It never takes it,
 *   so it cannot be lost here.
 */
export function WelcomeScreen() {
  const router = useRouter();
  const asked = useSearchParams().get("next");
  const next = afterWelcomePath(asked) as Route;
  const { details, ready, save } = useProfileDetails();
  // True once the person sends the form on this visit, so the profile it makes is not read as one they came with.
  const [submitted, setSubmitted] = useState(false);
  const [held, setHeld] = useState(false);
  const onward = afterWelcomePath(asked, held) as Route;

  const cameWithProfile = ready && details !== null && !submitted;

  useEffect(() => {
    if (cameWithProfile) router.replace(next);
  }, [cameWithProfile, next, router]);

  useEffect(() => {
    let watching = true;
    void hasHeldFile().then((found) => {
      if (watching) setHeld(found);
    });
    return () => {
      watching = false;
    };
  }, []);

  async function onSaved() {
    // Asked again now, because a held file is only good for a while and time has passed.
    router.replace(afterWelcomePath(asked, await hasHeldFile()) as Route);
  }

  // Nothing is drawn until the browser's profile is read, or while the person is being sent on.
  if (!ready || cameWithProfile || (submitted && details !== null)) {
    return <main aria-busy="true" aria-label="Loading" className={pageClass} />;
  }

  return (
    <main className={pageClass}>
      <div>
        <p className="text-xl font-bold tracking-tight">{APP_NAME}</p>
        <h1 className="mt-6 text-4xl leading-none font-bold tracking-tight text-balance">Choose your name</h1>
        <p className="mt-4 text-soft">
          You can change it later.
          {onward === "/import" && " Your films come next."}
        </p>
      </div>

      <ProfileForm
        action="Continue"
        onSubmit={(typed) => {
          setSubmitted(true);
          return save(typed);
        }}
        onSaved={onSaved}
      >
        <Link href={onward} className={quietLink}>
          Do this later
        </Link>
      </ProfileForm>
    </main>
  );
}
