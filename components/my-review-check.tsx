"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/button";
import { ReviewCheckFound } from "@/components/review-check-found";
import { reviewPartClass } from "@/components/review-layout";
import { ask } from "@/lib/api/ask";
import { REVIEW_CHECK_VIEW_TRIES, REVIEW_CHECK_VIEW_WAIT_MS } from "@/lib/config";
import { myReviewCheckAnswerSchema, type MyReviewCheck as Check } from "@/lib/reviews/check/wire";

type MyReviewCheckProps = {
  /** One of the person's own logs, whose review anyone may read. */
  logId: string;
  /** False when the review was published on this screen a moment ago, so the first look waits for the save to land. */
  settled: boolean;
  /** Told the tab the review sits in, once that is known, so the screen's way back to the film can lead to it. */
  onSits?: (tab: Check["sits"]) => void;
};

/**
 * What the review check found in the person's own review (#44), which nobody else is shown: where it sits on
 * the film's page, their own words for each of the three questions, and the two things they can say back. A
 * text in Thoughts has "This is a review", which asks a person to decide. A text that reads as not watched has
 * "I watched it", which wins at once.
 *
 * Nothing at all is drawn while there are no answers: before the check has landed, where it does not run, and
 * when it could not read the review.
 */
export function MyReviewCheck({ logId, settled, onSits }: MyReviewCheckProps) {
  const { check, sending, failed, send } = useMyReviewCheck(logId, settled);
  const sits = check?.sits;
  useEffect(() => {
    if (sits) onSits?.(sits);
  }, [sits, onSits]);
  if (!check) return null;

  const inThoughts = check.sits === "thoughts";

  return (
    <section aria-label="The review check" className={`${reviewPartClass} text-sm`}>
      {check.notWatched !== null && (
        <div className="mb-7">
          {/* Their own words, drawn as text. */}
          <p className="max-w-[58ch] text-soft">
            <span className="font-read text-[15px] text-ink [overflow-wrap:anywhere]">“{check.notWatched}”</span> reads as not watching it, so your
            rating isn’t in the Everyone score.
          </p>
          <Button variant="quiet" className="mt-3" disabled={sending} onClick={() => send("watched")}>
            I watched it
          </Button>
        </div>
      )}

      <h2 className="text-[15px] font-semibold">{inThoughts ? "In Thoughts" : "In Reviews"}</h2>
      {inThoughts && <p className="mt-1 max-w-[58ch] text-soft">{whyInThoughts(check.found)}</p>}
      <ReviewCheckFound found={check.found} className="mt-3.5" />

      <div role="status">
        {check.appeal === "asked" && <p className="mt-4 text-soft">Asked. A person will read it.</p>}
        {check.appeal === "kept" && <p className="mt-4 text-soft">A person read it and kept it in Thoughts.</p>}
        {check.appeal === "moved" && <p className="mt-4 text-soft">A person read it and moved it to Reviews.</p>}
      </div>
      {inThoughts && check.appeal === null && (
        <Button variant="quiet" className="mt-4" disabled={sending} onClick={() => send("appeal")}>
          This is a review
        </Button>
      )}
      {failed && (
        <p role="alert" className="mt-3 text-soft">
          Your answer didn’t save. Try again.
        </p>
      )}

      <p className="mt-2">
        <Link
          href="/promises#review-check"
          className="inline-flex min-h-11 items-center text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink hover:decoration-ink motion-reduce:transition-none"
        >
          How this is checked
        </Link>
      </p>
    </section>
  );
}

/** Which of the three had no answer, in one line. With no mention of the film, the other two cannot count either. */
function whyInThoughts(found: Check["found"]): string {
  if (found.film === null) return "The check found no mention of the film.";
  if (found.reaction === null && found.specific === null) {
    return "The check found nothing on what you thought or felt, and nothing that points to something in the film.";
  }
  if (found.reaction === null) return "The check found nothing on what you thought or felt.";
  return "The check found nothing that points to something in the film.";
}

/**
 * Reads what the check found from /api/v1/me/logs/:id/review-check, and sends the person's two answers. While
 * answers about words just saved are on their way it asks again, REVIEW_CHECK_VIEW_TRIES times at most. A read
 * that fails shows nothing: the review itself is on screen either way.
 */
function useMyReviewCheck(logId: string, settled: boolean) {
  const route = `/api/v1/me/logs/${logId}/review-check`;
  const [check, setCheck] = useState<Check | null>(null);
  const [state, setState] = useState<"idle" | "sending" | "failed">("idle");

  useEffect(() => {
    let stopped = false;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function read() {
      tries += 1;
      const answer = await ask("GET", route);
      if (stopped) return;
      const got = answer.answered && answer.ok ? myReviewCheckAnswerSchema.safeParse(answer.body) : null;
      if (!got?.success) return;
      setCheck(got.data.check);
      if (got.data.waiting && tries < REVIEW_CHECK_VIEW_TRIES) timer = setTimeout(read, REVIEW_CHECK_VIEW_WAIT_MS);
    }
    timer = setTimeout(read, settled ? 0 : REVIEW_CHECK_VIEW_WAIT_MS);

    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [route, settled]);

  /** Sends one of the two answers. What is drawn afterwards is what the server saved. */
  async function send(what: "appeal" | "watched") {
    if (state === "sending") return;
    setState("sending");
    const answer = await ask("POST", `${route}/${what}`);
    const saved = answer.answered && answer.ok ? myReviewCheckAnswerSchema.safeParse(answer.body) : null;
    if (!saved?.success) return setState("failed");
    setCheck(saved.data.check);
    setState("idle");
  }

  return { check, sending: state === "sending", failed: state === "failed", send };
}
