import { recordAdminAction } from "@/lib/admin/actions";
import { answerWithAdmin } from "@/lib/admin/answers";
import { requireAdmin } from "@/lib/admin/session";
import { refuse } from "@/lib/api/answers";
import { refuseOverLimit } from "@/lib/limits";
import { reviewCheckConfigured } from "@/lib/reviews/check/ask";
import { catchUp } from "@/lib/reviews/check/run";
import { checkCounts } from "@/lib/reviews/check/saved";
import type { ReviewChecksRunAnswer } from "@/lib/reviews/check/wire";

/**
 * Asks about some of the public reviews that have no answers yet: REVIEW_CHECK_CATCH_UP_MAX at most. Admins only:
 * anyone else gets a 404. It takes nothing, and answers with what came of them and how many still wait, so an
 * admin sends it again until none do. The oldest are asked about first, and it stops at the day's cap
 * (catchUp in lib/reviews/check/run.ts). This is how reviews that came in a file get checked.
 */
export async function POST() {
  const admin = await requireAdmin();
  const over = await refuseOverLimit("admin", admin.id);
  if (over) return over;

  return answerWithAdmin(async () => {
    if (!reviewCheckConfigured()) return refuse(503, "The review check is off on this copy. It has no ANTHROPIC_API_KEY.");
    const run = await catchUp();
    recordAdminAction(admin.id, { action: "run-review-checks", ...run });
    return Response.json({ run, waiting: (await checkCounts()).waiting } satisfies ReviewChecksRunAnswer);
  });
}
