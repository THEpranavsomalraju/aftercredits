"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { BlockWindow } from "@/components/block-window";
import { MoreMenu } from "@/components/more-menu";
import { ReportWindow } from "@/components/report-window";
import { BLOCKED_ADDRESS } from "@/lib/people/shown";

type ReviewMoreProps = {
  /** The signed-in person's id, as the server gave it. It goes back with a block (see SIGNED_IN_AS_HEADER). */
  account: string;
  /** The review, and its writer's username. */
  review: { id: string; author: string };
  /** A smaller button, for a review in a list. */
  small?: boolean;
  /**
   * Runs once the writer is blocked. Left out on the review's own screen, which is no longer there for the
   * reader: they are taken to "Blocked" on their Account screen, where the block can be seen and taken back.
   */
  onBlocked?: () => void;
};

/**
 * The menu of things done rarely to someone else's review: report it, or block its writer. "Block" asks first,
 * and "Report review" opens its window. The writer is never told of either.
 */
export function ReviewMore({ account, review, small = false, onBlocked }: ReviewMoreProps) {
  const router = useRouter();
  // The window that is open, and how many have been opened: each opening starts from nothing. Neither window is
  // in the page until one is first asked for.
  const [asking, setAsking] = useState<{ what: "block" | "report" | null; time: number }>({ what: null, time: 0 });
  const close = () => setAsking({ what: null, time: asking.time });
  const ask = (what: "block" | "report") => setAsking({ what, time: asking.time + 1 });

  return (
    <>
      <MoreMenu
        label={`More: review by ${review.author}`}
        align="end"
        small={small}
        items={[
          { label: "Report review", onSelect: () => ask("report") },
          { label: `Block ${review.author}`, onSelect: () => ask("block") },
        ]}
      />
      {asking.time > 0 && (
        <>
          <ReportWindow
            key={`report-${asking.time}`}
            open={asking.what === "report"}
            onClose={close}
            target={{ type: "review", id: review.id }}
            name={review.author}
          />
          <BlockWindow
            key={`block-${asking.time}`}
            open={asking.what === "block"}
            onClose={close}
            account={account}
            username={review.author}
            name={review.author}
            onBlocked={() => {
              close();
              // Replaced, so going back does not land on a page that is no longer there.
              if (onBlocked) onBlocked();
              else router.replace(BLOCKED_ADDRESS);
            }}
          />
        </>
      )}
    </>
  );
}
