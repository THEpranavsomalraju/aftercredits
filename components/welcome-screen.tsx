"use client";

import type { Route } from "next";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, buttonClass } from "@/components/button";
import { ProfileForm } from "@/components/profile-form";
import { ProfilePicture } from "@/components/profile-picture";
import { afterWelcomePath } from "@/lib/auth/paths";
import { APP_NAME } from "@/lib/config";
import { hasHeldFile } from "@/lib/import/held-store";
import { useMyProfile } from "@/lib/profile/use-profile";

const pageClass = "mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-4 py-11";
const quietLink =
  "flex min-h-11 cursor-pointer items-center rounded-xs text-sm text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink disabled:cursor-default disabled:opacity-40";

/**
 * The welcome step: one screen where a new person chooses a username and a name, or leaves
 * it for later. A first sign-in ends here (see afterSignInPath), and WelcomeGate sends back anyone who left
 * without finishing. Where each way out leads is decided in one place, afterWelcomePath.
 *
 * - Someone who already has a profile is sent straight on to `next`.
 * - Someone who does this later is given a random username by the server. Where the site has no database, they
 *   simply go on without one.
 * - This step only looks at a file held from the public screen (/try). It never takes it,
 *   so it cannot be lost here.
 */
export function WelcomeScreen() {
  const router = useRouter();
  const asked = useSearchParams().get("next");
  const next = afterWelcomePath(asked) as Route;
  const { status, details, keptIn, save, skip, retry } = useMyProfile();
  // Set from the press of a button until it is refused, or the next screen is here. The profile it makes is
  // then not read as one the person came with.
  const [busy, setBusy] = useState<"saving" | "skipping" | null>(null);
  const [held, setHeld] = useState(false);
  const [skipProblem, setSkipProblem] = useState("");
  const onward = afterWelcomePath(asked, held) as Route;

  const cameWithProfile = details !== null && busy === null;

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

  async function goOn() {
    // This step can be taller than the window. The next page starts at its top, not where this one was left.
    window.scrollTo(0, 0);
    // Asked again now, because a held file is only good for a while and time has passed.
    router.replace(afterWelcomePath(asked, await hasHeldFile()) as Route);
  }

  async function doThisLater() {
    setBusy("skipping");
    setSkipProblem("");
    const result = await skip();
    if (result.ok) return goOn();
    setBusy(null);
    setSkipProblem(result.reason);
  }

  // Only the name of the site is drawn until the profile is read, or while a person who came with one is sent on.
  if (status === "loading" || cameWithProfile) {
    return (
      <main aria-busy="true" aria-label="Loading" className={pageClass}>
        <p className="text-xl font-bold tracking-tight">{APP_NAME}</p>
      </main>
    );
  }

  if (status === "failed") {
    return (
      <main className={pageClass}>
        <div role="alert">
          <p className="text-xl font-bold tracking-tight">{APP_NAME}</p>
          <h1 className="mt-6 text-4xl leading-none font-bold tracking-tight text-balance">Your profile didn’t load</h1>
          <p className="mt-4 text-soft">Try again, or choose a name later.</p>
        </div>
        <div className="grid gap-3">
          <Button onClick={retry}>Try again</Button>
          <Link href={onward} className={buttonClass("quiet")}>
            Carry on
          </Link>
        </div>
      </main>
    );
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

      {/* Saved by itself, before or without a name: a picture needs no username. */}
      <ProfilePicture busy={busy !== null} />

      <ProfileForm
        action="Continue"
        busy={busy !== null}
        onSubmit={async (typed) => {
          setBusy("saving");
          setSkipProblem("");
          const result = await save(typed);
          if (!result.ok) setBusy(null);
          return result;
        }}
        onSaved={goOn}
      >
        {keptIn === "account" ? (
          <button type="button" onClick={doThisLater} disabled={busy !== null} aria-busy={busy === "skipping"} className={quietLink}>
            Do this later
          </button>
        ) : (
          <Link href={onward} className={quietLink}>
            Do this later
          </Link>
        )}
      </ProfileForm>

      {skipProblem && (
        <p role="alert" className="text-sm">
          {skipProblem}
        </p>
      )}
    </main>
  );
}
