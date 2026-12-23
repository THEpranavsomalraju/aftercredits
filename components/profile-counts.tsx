"use client";

import { formatCount } from "@/lib/format";
import { useProfileDetails } from "@/lib/profile/use-profile";

/**
 * "412 films logged, 23 following". Gone when the person turned "Show my counts" off.
 * That choice is kept in the browser, so until it is read the line holds its place unseen,
 * and hidden counts never flash up.
 */
export function ProfileCounts({ filmCount, followingCount }: { filmCount: number; followingCount: number }) {
  const { details, ready } = useProfileDetails();
  if (ready && details?.showCounts === false) return null;

  return (
    <p className={`mt-2.5 text-soft tabular-nums ${ready ? "" : "invisible"}`}>
      {formatCount(filmCount)}&nbsp;{filmCount === 1 ? "film" : "films"} logged, {formatCount(followingCount)}&nbsp;following
    </p>
  );
}
