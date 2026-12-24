"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/button";
import { ask, refusal } from "@/lib/api/ask";
import type { AppealRuling as Ruling } from "@/lib/reviews/check/wire";

/**
 * The two things an admin can decide about one appeal (#44). Either is sent to
 * POST /api/v1/admin/review-appeals/:id, and the list is read again once it is saved.
 */
export function AppealRuling({ logId }: { logId: string }) {
  const router = useRouter();
  const [state, setState] = useState<{ sending: boolean; error: string | null }>({ sending: false, error: null });

  async function rule(ruling: Ruling) {
    setState({ sending: true, error: null });
    const answer = await ask("POST", `/api/v1/admin/review-appeals/${logId}`, { body: { ruling } });
    if (answer.answered && answer.ok) return router.refresh();
    setState({ sending: false, error: (answer.answered && refusal(answer.body)) || "The ruling didn’t save. Try again." });
  }

  return (
    <div className="mt-5">
      <div className="flex flex-wrap gap-3">
        <Button disabled={state.sending} onClick={() => rule("moved")}>
          Move to Reviews
        </Button>
        <Button variant="quiet" disabled={state.sending} onClick={() => rule("kept")}>
          Keep in Thoughts
        </Button>
      </div>
      {state.error && (
        <p role="alert" className="mt-3 text-sm text-soft">
          {state.error}
        </p>
      )}
    </div>
  );
}
