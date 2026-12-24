"use client";

import { useState } from "react";
import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { sendBlock } from "@/lib/people/account";
import type { BlockedRead } from "@/lib/people/source";

/**
 * "Blocked", on the Account screen: everyone the person has blocked, newest first, each with a button that
 * unblocks in one press. The person stays in the list until the page is opened again, so pressing the button
 * once more blocks them again. Nobody is told either way. Nothing is drawn for someone who has blocked nobody.
 *
 * The names are not links: a person who is blocked has no page for whoever blocked them.
 */
export function BlockedPeople({ account, blocked }: BlockedRead) {
  // Every press since the page was drawn, by username: true while that person is blocked.
  const [changed, setChanged] = useState<Record<string, boolean>>({});
  // Why the last press was not saved, and whose button it was.
  const [problem, setProblem] = useState<{ username: string; reason: string } | null>(null);

  if (blocked.length === 0) return null;

  function change(username: string, on: boolean) {
    setProblem(null);
    setChanged((all) => ({ ...all, [username]: on }));
    void sendBlock(account, username, on).then((sent) => {
      if (sent.ok) return;
      // Not saved, so the button goes back to how it was, and the line says why.
      setChanged((all) => ({ ...all, [username]: !on }));
      setProblem({ username, reason: sent.reason });
    });
  }

  return (
    <section aria-labelledby="blocked" className="mt-10 max-w-[560px] scroll-mt-24">
      <h3 id="blocked" className="text-xl leading-tight font-semibold">
        Blocked
      </h3>
      <p className="mt-1 text-soft">Only you can see this.</p>
      <ul className="mt-4 border-t border-line">
        {blocked.map((person) => {
          const isBlocked = changed[person.username] ?? true;
          return (
            <li key={person.username} className="border-b border-line py-3">
              <div className="grid grid-cols-[36px_minmax(0,1fr)_auto] items-center gap-3">
                <Avatar name={person.displayName} />
                <div className="grid min-w-0 leading-snug">
                  <span className="truncate font-semibold">{person.displayName}</span>
                  <span className="truncate text-sm text-soft">@{person.username}</span>
                </div>
                <Button
                  variant={isBlocked ? "outlined" : "quiet"}
                  onClick={() => change(person.username, !isBlocked)}
                  // One width for both words, so the row does not shift when the label changes.
                  className="w-[118px]"
                >
                  {isBlocked ? "Unblock" : "Block"}
                  {/* The name is read out but not shown, so a list of these buttons can be told apart by ear. */}
                  <span className="sr-only">&nbsp;{person.username}</span>
                </Button>
              </div>
              {problem?.username === person.username && (
                <p role="alert" className="mt-1.5 text-sm text-soft">
                  {problem.reason}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
