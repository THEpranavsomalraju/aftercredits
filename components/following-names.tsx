"use client";

import type { Route } from "next";
import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { pictureAddress } from "@/lib/profile/picture-wire";
import { useFollowChanges } from "@/components/follows";
import { quietLink } from "@/components/profile-parts";
import { PEOPLE_NAMES_SHOWN } from "@/lib/config";
import type { PersonNamed } from "@/lib/people/shown";

type FollowingNamesProps = {
  /** Everyone the reader followed as the page was drawn, in alphabetical order. */
  following: PersonNamed[];
  /** The person "Lately" is narrowed to, or null for everyone. */
  by: PersonNamed | null;
  /** True while the page shows everyone on Halation in place of "Lately": "All" is then not where the reader is. */
  everyone?: boolean;
};

const nameClass = (current: boolean) =>
  "flex min-h-11 items-center gap-2.5 whitespace-nowrap rounded-full pr-3.5 pl-2.5 transition-colors duration-150 ease-out hover:text-ink " +
  "max-lg:inset-ring lg:min-h-10 lg:rounded-xs lg:px-0 " +
  (current ? "font-semibold text-ink max-lg:inset-ring-soft" : "text-soft max-lg:inset-ring-line");

/**
 * The people a reader follows, beside "Lately": down the side column on a wide screen, and a row the thumb
 * moves on a phone. Pressing a name narrows "Lately" to that person, at an address of its own (/people?by=mara),
 * and pressing it again, or "All", shows everyone.
 *
 * THEY ARE IN ALPHABETICAL ORDER AND NO OTHER, and nothing is counted. A person followed or unfollowed on this
 * page joins or leaves the names at once. With nobody followed it draws nothing.
 */
export function FollowingNames({ following, by, everyone = false }: FollowingNamesProps) {
  const changed = useFollowChanges();
  const names: PersonNamed[] = [
    ...following.filter((person) => changed[person.username]?.on !== false),
    ...Object.entries(changed).flatMap(([username, change]) =>
      change.on && !following.some((person) => person.username === username) ? [{ username, displayName: change.displayName, picture: change.picture }] : [],
    ),
  ].sort((a, b) => a.displayName.localeCompare(b.displayName, "en") || a.username.localeCompare(b.username, "en"));

  if (names.length === 0) return null;
  // The first of them, and always the one the page is narrowed to.
  const shown = names.filter((person, at) => at < PEOPLE_NAMES_SHOWN || person.username === by?.username);

  return (
    <nav aria-labelledby="people-following" className="mt-6 lg:mt-7 lg:flex lg:min-h-0 lg:flex-col">
      <h2 id="people-following" className="mb-1.5 leading-[1.3] font-semibold tracking-[-0.01em]">
        Following
      </h2>
      {/* On a phone the row runs to both edges of the screen. On a wide screen it scrolls by itself when it is taller than the window. */}
      <ul className="people-names flex gap-1.5 max-lg:-mx-4 max-lg:overflow-x-auto max-lg:px-4 max-lg:py-1 lg:-mx-1.5 lg:min-h-0 lg:flex-col lg:gap-0 lg:overflow-y-auto lg:px-1.5">
        <li>
          <Link href="/people" scroll={false} aria-current={by === null && !everyone ? "true" : undefined} className={`${nameClass(by === null && !everyone)} max-lg:pl-3.5`}>
            All
          </Link>
        </li>
        {shown.map((person) => {
          const current = person.username === by?.username;
          return (
            <li key={person.username}>
              <Link
                href={(current ? "/people" : `/people?by=${encodeURIComponent(person.username)}`) as Route}
                scroll={false}
                aria-current={current ? "true" : undefined}
                className={nameClass(current)}
              >
                <Avatar name={person.displayName} size="small" picture={pictureAddress(person.username, person.picture)} />
                {person.displayName}
              </Link>
            </li>
          );
        })}
      </ul>
      {names.length > shown.length && (
        <p className="mt-1">
          <Link href="/profile/following" className={quietLink}>
            Show all
          </Link>
        </p>
      )}
    </nav>
  );
}
