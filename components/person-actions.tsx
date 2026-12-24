"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { BlockWindow } from "@/components/block-window";
import { FollowButton } from "@/components/follow-button";
import { MoreMenu } from "@/components/more-menu";
import { ReportWindow } from "@/components/report-window";
import { BLOCKED_ADDRESS } from "@/lib/people/shown";
import { sendFollow } from "@/lib/people/account";
import { personAddress } from "@/lib/people/shown";

type PersonActionsProps = {
  /** The signed-in person's id, as the server gave it. It goes back with every follow (see SIGNED_IN_AS_HEADER). */
  account: string;
  /** The person this profile is of. */
  username: string;
  /** Their name as the page shows it. */
  name: string;
  /** True when the reader follows them as the page opens. */
  following: boolean;
};

/**
 * What a reader can do on someone else's profile: follow them, and the menu of things done rarely: "Copy link",
 * "Report" and "Block".
 *
 * A follow is saved through the follow routes. The button changes at once, and changes back with the reason when
 * the server refuses. Unfollowing is one press and asks nothing. Nobody is told either way, and no count is shown.
 *
 * "Block" asks first. Once it is saved this profile is no longer there for the reader, so they are taken to
 * "Blocked" on their Account screen, where the block can be seen and taken back. "Report" opens its window.
 */
export function PersonActions({ account, username, name, following: startsFollowing }: PersonActionsProps) {
  const router = useRouter();
  // The window that is open, and how many have been opened: each opening starts from nothing. Neither window is
  // in the page until one is first asked for.
  const [asking, setAsking] = useState<{ what: "block" | "report" | null; time: number }>({ what: null, time: 0 });
  const close = () => setAsking({ what: null, time: asking.time });
  const [following, setFollowing] = useState(startsFollowing);
  // Why the last follow was not saved.
  const [problem, setProblem] = useState<string | null>(null);
  // What the menu just did, said under the buttons and read out.
  const [said, setSaid] = useState("");

  function follow(on: boolean) {
    setProblem(null);
    setSaid("");
    setFollowing(on);
    void sendFollow(account, username, on).then((sent) => {
      if (sent.ok) return;
      // Not saved, so the button goes back to how it was, and the line says why.
      setFollowing(!on);
      setProblem(sent.reason);
    });
  }

  function ask(what: "block" | "report") {
    setProblem(null);
    setAsking({ what, time: asking.time + 1 });
  }

  async function copyLink() {
    setProblem(null);
    try {
      await navigator.clipboard.writeText(new URL(personAddress(username), window.location.origin).href);
      setSaid("Link copied");
    } catch {
      setSaid("The link didn’t copy. Try again.");
    }
  }

  return (
    <div className="mt-4">
      <div className="flex items-center gap-2">
        <FollowButton name={username} following={following} onChange={follow} main className="min-w-[118px] lg:flex-1" />
        <MoreMenu
          label="More"
          items={[
            { label: "Copy link", onSelect: () => void copyLink() },
            { label: "Report", onSelect: () => ask("report") },
            { label: "Block", onSelect: () => ask("block") },
          ]}
          onOpen={() => setSaid("")}
        />
      </div>
      {problem && (
        <p role="alert" className="mt-2 text-sm text-soft">
          {problem}
        </p>
      )}
      <p role="status" className="mt-2 text-sm text-soft empty:hidden">
        {said}
      </p>
      {asking.time > 0 && (
        <>
          <ReportWindow key={`report-${asking.time}`} open={asking.what === "report"} onClose={close} target={{ type: "person", username }} name={name} />
          <BlockWindow
            key={`block-${asking.time}`}
            open={asking.what === "block"}
            onClose={close}
            account={account}
            username={username}
            name={name}
            // Replaced, so going back does not land on a page that is no longer there.
            onBlocked={() => router.replace(BLOCKED_ADDRESS)}
          />
        </>
      )}
    </div>
  );
}
