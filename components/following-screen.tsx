import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { pictureAddress } from "@/lib/profile/picture-wire";
import { FollowControl, FollowProblem, FollowsProvider } from "@/components/follows";
import { PersonName } from "@/components/person-name";
import { quietLink, ScreenTitle } from "@/components/profile-parts";
import type { FollowingScreen as FollowingRead } from "@/lib/people/source";

/**
 * "Following", a screen of the person's own profile (/profile/following): everyone they follow, in alphabetical
 * order, each with a button that unfollows in one press. The person stays in the list until the page is opened
 * again, so pressing the button once more follows them again. Nobody is told either way.
 *
 * Only the person themselves is ever shown this list.
 */
export function FollowingScreen({ account, real, following }: FollowingRead) {
  return (
    <FollowsProvider account={account}>
      <section aria-labelledby="following" className="mt-3">
        <ScreenTitle id="following">Following</ScreenTitle>
        {following.length === 0 ? (
          <p className="mt-2 text-soft">
            You’re not following anyone.{" "}
            <Link href="/people" className={quietLink}>
              Find people
            </Link>
          </p>
        ) : (
          <>
            <p className="mt-1 text-soft">Only you can see this.</p>
            <ul className="mt-4 border-t border-line">
              {following.map((person) => (
                <li key={person.username} className="border-b border-line py-3">
                  <div className="grid grid-cols-[36px_minmax(0,1fr)_auto] items-center gap-3">
                    <Avatar name={person.displayName} picture={real ? pictureAddress(person.username, person.picture) : undefined} />
                    <div className="grid min-w-0 leading-snug">
                      <PersonName name={real ? person.username : person.displayName} label={person.displayName} hasPage={real} className="truncate font-semibold" />
                      {real && <span className="truncate text-sm text-soft">@{person.username}</span>}
                    </div>
                    <FollowControl person={person} following />
                  </div>
                  <FollowProblem username={person.username} className="mt-1.5" />
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </FollowsProvider>
  );
}
