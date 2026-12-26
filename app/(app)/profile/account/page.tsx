import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BlockedPeople } from "@/components/blocked-people";
import { Button } from "@/components/button";
import { ChangePassword } from "@/components/change-password";
import { DeleteAccount } from "@/components/delete-account";
import { DownloadData } from "@/components/download-data";
import { HideFromVisitorsSwitch } from "@/components/hide-from-visitors-switch";
import { HideScoresSwitch } from "@/components/hide-scores-switch";
import { ImportLast } from "@/components/import-place";
import { LogsLeftHere } from "@/components/logs-left-here";
import { BackToProfile, quietLink, ScreenTitle } from "@/components/profile-parts";
import { ProfilePictureSection } from "@/components/profile-picture";
import { WhereKept } from "@/components/where-kept";
import { hasPassword } from "@/lib/auth/recovery";
import { sessionClaims } from "@/lib/auth/session";
import { getMyImportRecorded } from "@/lib/import/recorded";
import { getLogSurroundings } from "@/lib/logs/source";
import { getBlocked } from "@/lib/people/source";
import { getMyHiddenFromVisitors } from "@/lib/profile/hidden";

export const metadata: Metadata = { title: "Account" };

// The settings and the ways out, beside the profile's side column: "Picture", "Scores", "Privacy", "Your data" with the download,
// "Import" once there is one on record, "Blocked" once the person has blocked someone, "Password" for an account
// that signs in with one, "Sign out" and, last of all, "Delete account".
export default function ProfileAccountPage() {
  return (
    <>
      <BackToProfile />
      <div className="mt-3">
        <ScreenTitle id="account">Account</ScreenTitle>
      </div>

      {/* Only where the account keeps profiles: a copy with no database keeps no pictures. */}
      <ProfilePictureSection />

      <section aria-labelledby="scores" className="mt-10 max-w-[560px]">
        <h3 id="scores" className="text-xl leading-tight font-semibold">
          Scores
        </h3>
        <HideScoresSwitch />
      </section>

      {/* Only where the account keeps profiles: a copy with no database has no public pages to hide. */}
      <Suspense>
        <Privacy />
      </Suspense>

      <section aria-labelledby="your-data" className="mt-10">
        <h3 id="your-data" className="text-xl leading-tight font-semibold">
          Your data
        </h3>
        {/* The line waits until it is known whether the card comes with it, so the two arrive in one pass. */}
        <WhereKept />
        <LogsLeftHere className="mt-4 mb-4" />
        <p className="mt-2 max-w-[52ch] text-soft">
          The download is one zip of your log and reviews, Want to watch, your lists, your favourites, your double
          bills and your calls, in files other tools can read. Private logs and private reviews are in it.
        </p>
        {/* The button waits for the logs, so a press always gets all of them. */}
        <Suspense
          fallback={
            <Button variant="quiet" disabled className="mt-4">
              Download everything
            </Button>
          }
        >
          <DownloadMyData />
        </Suspense>
      </section>

      {/* Here once the person has imported. Until then the way in is first among the profile's sections. */}
      <Suspense>
        <ImportOnRecord />
      </Suspense>

      {/* Here once the person has blocked someone: where a block is seen and taken back. */}
      <Suspense>
        <Blocked />
      </Suspense>

      {/* Only for an account that signs in with an email and password. One made with Google has none to change. */}
      <Suspense>
        <Password />
      </Suspense>

      <form action="/auth/sign-out" method="post" className="mt-12">
        <Button type="submit" variant="quiet">
          Sign out
        </Button>
      </form>
      {/* The very last control, under Sign out: never beside a person's films, and never beside the download. */}
      <DeleteAccount />
      <p className="mt-5 text-sm">
        <Link href="/promises" className={quietLink}>
          What you can count on
        </Link>
      </p>
    </>
  );
}

async function Password() {
  if (!hasPassword(await sessionClaims())) return null;
  return (
    <section aria-labelledby="password" className="mt-10">
      <h3 id="password" className="text-xl leading-tight font-semibold">
        Password
      </h3>
      <ChangePassword />
    </section>
  );
}

async function Blocked() {
  const read = await getBlocked();
  return read && <BlockedPeople {...read} />;
}

async function Privacy() {
  const hidden = await getMyHiddenFromVisitors();
  if (hidden === null) return null;
  return (
    <section aria-labelledby="privacy" className="mt-10 max-w-[560px]">
      <h3 id="privacy" className="text-xl leading-tight font-semibold">
        Privacy
      </h3>
      <HideFromVisitorsSwitch start={hidden} />
    </section>
  );
}

async function ImportOnRecord() {
  return <ImportLast recorded={await getMyImportRecorded()} />;
}

async function DownloadMyData() {
  return <DownloadData around={await getLogSurroundings()} />;
}
