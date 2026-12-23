"use client";

import type { Route } from "next";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, buttonClass } from "@/components/button";
import { ProfileForm } from "@/components/profile-form";
import { afterWelcomePath } from "@/lib/auth/paths";
import { APP_NAME } from "@/lib/config";
import { hasHeldFile } from "@/lib/import/held-store";
import type { ProfileDetails } from "@/lib/profile/details";
import { useMyProfile } from "@/lib/profile/use-profile";

const pageClass = "mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-4 py-11";
const quietLink =
  "flex min-h-11 cursor-pointer items-center rounded-xs text-sm text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink disabled:cursor-default disabled:opacity-40";

/** Shows a person who is about to skip what a random username looks like. The one they get is another. */
const EXAMPLE_USERNAME = "grainy_projector";

/**
 * The welcome step: a new person chooses a username and a name, then says whether they
 * are bringing films with them. A first sign-in ends here (see afterSignInPath), and WelcomeGate sends back
 * anyone who left without finishing. The page the person was going to is in `next`.
 *
 * - Someone who already has a profile is sent straight on to `next`.
 * - Someone who does this later is given a random username by the server, so nobody is without one. Where the
 *   site has no database, the profile stays in the browser and they simply go on without a username.
 * - Someone who read a file on the public screen (/try) goes straight from the form to the
 *   import screen, where the held file is waiting. This step only looks at the held file.
 *   It never takes it, so it cannot be lost here.
 */
export function WelcomeScreen() {
  const router = useRouter();
  const next = afterWelcomePath(useSearchParams().get("next")) as Route;
  const { status, details, keptIn, save, skip, retry, readBrowserCopy } = useMyProfile();
  // True once the person sends the form or skips on this visit, so the profile it makes is not read as one they came with.
  const [submitted, setSubmitted] = useState(false);
  // Set when the form is saved and no file is held: the person is asked about their films.
  const [asking, setAsking] = useState<ProfileDetails | null>(null);
  const [held, setHeld] = useState(false);
  const [saving, setSaving] = useState(false);
  const [skipping, setSkipping] = useState(false);
  const [skipProblem, setSkipProblem] = useState("");

  const cameWithProfile = details !== null && !submitted;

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

  async function onSaved(saved: ProfileDetails) {
    // Asked again now, because a held file is only good for a while and time has passed.
    if (await hasHeldFile()) router.replace("/import");
    else setAsking(saved);
  }

  async function doThisLater() {
    if (skipping || saving) return;
    setSkipping(true);
    setSkipProblem("");
    setSubmitted(true);
    const result = await skip();
    if (result.ok) {
      // It stays busy until the next page is here, so nothing can be pressed on the way out.
      router.replace((await hasHeldFile()) ? "/import" : next);
      return;
    }
    setSkipping(false);
    setSkipProblem(result.reason);
  }

  if (asking) return <FilmsStep details={asking} next={next} />;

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
          <h1 className="mt-6 text-4xl leading-none font-bold tracking-tight text-balance">We could not open your profile</h1>
          <p className="mt-4 text-soft">
            Something went wrong on our side, and nothing was changed. Try again, or carry on and choose your name another
            time.
          </p>
        </div>
        <div className="grid gap-3">
          <Button onClick={retry}>Try again</Button>
          <Link href={next} className={buttonClass("quiet")}>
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
          This is how people will know you here. You can change it later.
          {held && " Your films are held, and come straight after."}
        </p>
      </div>

      <ProfileForm
        // A person who set up a profile here before profiles were saved in the account does not type it again.
        start={readBrowserCopy()}
        action="Continue"
        offerRandom
        busy={skipping}
        onSubmit={async (typed) => {
          setSubmitted(true);
          setSkipProblem("");
          setSaving(true);
          const result = await save(typed);
          // After a save that worked it stays busy, because the next screen is on its way.
          if (!result.ok) setSaving(false);
          return result;
        }}
        onSaved={onSaved}
      >
        {keptIn === "account" ? (
          <button type="button" onClick={doThisLater} disabled={skipping || saving} aria-busy={skipping} className={quietLink}>
            Do this later
          </button>
        ) : (
          <Link href={held ? "/import" : next} className={quietLink}>
            Do this later
          </Link>
        )}
      </ProfileForm>

      {keptIn === "account" && (
        <p className="text-sm text-soft">
          If you do this later, we give you a random username and name, such as @{EXAMPLE_USERNAME}. You can change both
          whenever you like, with &ldquo;Edit profile&rdquo; on your profile.
        </p>
      )}
      {skipProblem && (
        <p role="alert" className="text-sm">
          {skipProblem}
        </p>
      )}
    </main>
  );
}

/** The step after the form: bring films over from another place, or start with none. */
function FilmsStep({ details, next }: { details: ProfileDetails; next: Route }) {
  return (
    <main className={pageClass}>
      <div>
        <p className="text-xl font-bold tracking-tight">{APP_NAME}</p>
        <h1 className="mt-6 text-4xl leading-none font-bold tracking-tight text-balance wrap-anywhere">
          Welcome, {details.displayName}
        </h1>
        <p role="status" className="mt-4 text-soft">
          You are @{details.username}. If you kept a log somewhere else, it can come with you.
        </p>
      </div>

      <div className="grid gap-3">
        <Link href="/import" className={buttonClass("white")}>
          Bring your films with you
        </Link>
        <Link href={next} className={buttonClass("quiet")}>
          Start fresh
        </Link>
      </div>
    </main>
  );
}
