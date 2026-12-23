"use client";

import type { Route } from "next";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { buttonClass } from "@/components/button";
import { ProfileForm } from "@/components/profile-form";
import { afterWelcomePath } from "@/lib/auth/paths";
import { APP_NAME } from "@/lib/config";
import { hasHeldFile } from "@/lib/import/held-store";
import type { ProfileDetails } from "@/lib/profile/details";
import { useProfileDetails } from "@/lib/profile/use-profile";

const pageClass = "mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-4 py-11";
const quietLink =
  "flex min-h-11 items-center rounded-xs text-sm text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink";

/**
 * The welcome step: a new person chooses a username and a name, then says whether they
 * are bringing films with them. Sign-in ends here (see afterSignInPath), with the page the
 * person was going to in `next`.
 *
 * - Someone who already has a profile is sent straight on to `next`.
 * - Someone who read a file on the public screen (/try) goes straight from the form to the
 *   import screen, where the held file is waiting. This step only looks at the held file.
 *   It never takes it, so it cannot be lost here.
 */
export function WelcomeScreen() {
  const router = useRouter();
  const next = afterWelcomePath(useSearchParams().get("next")) as Route;
  const { details, ready, save } = useProfileDetails();
  // True once the person sends the form on this visit, so the profile it makes is not read as one they came with.
  const [submitted, setSubmitted] = useState(false);
  // Set when the form is kept and no file is held: the person is asked about their films.
  const [asking, setAsking] = useState<ProfileDetails | null>(null);
  const [held, setHeld] = useState(false);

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

  async function onSaved(kept: ProfileDetails) {
    // Asked again now, because a held file is only good for a while and time has passed.
    if (await hasHeldFile()) router.replace("/import");
    else setAsking(kept);
  }

  if (asking) return <FilmsStep details={asking} next={next} />;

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
          This is how people will know you here. You can change it later.
          {held && " Your films are held, and come straight after."}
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
        <Link href={held ? "/import" : next} className={quietLink}>
          Do this later
        </Link>
      </ProfileForm>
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
