import { answerWithAdmin } from "@/lib/admin/answers";
import { requireAdmin } from "@/lib/admin/session";
import { REVIEW_CHECK_MODEL } from "@/lib/config";
import { refuseOverLimit } from "@/lib/limits";
import { reviewCheckConfigured } from "@/lib/reviews/check/ask";
import { REVIEW_CHECK_PROMPT_VERSION } from "@/lib/reviews/check/prompt";
import { checkCounts, recentChecks } from "@/lib/reviews/check/saved";
import type { AdminReviewChecksAnswer } from "@/lib/reviews/check/wire";

/**
 * What the review check found (#44): the newest checks with each review's words, answers and quotes, and the
 * counts across all of them. Admins only: anyone else gets a 404. Nobody else is shown any of this yet.
 */
export async function GET() {
  const admin = await requireAdmin();
  const over = await refuseOverLimit("admin", admin.id);
  if (over) return over;

  return answerWithAdmin(async () => {
    const answer: AdminReviewChecksAnswer = {
      on: reviewCheckConfigured(),
      promptVersion: REVIEW_CHECK_PROMPT_VERSION,
      model: REVIEW_CHECK_MODEL,
      counts: await checkCounts(),
      ...(await recentChecks()),
    };
    return Response.json(answer);
  });
}
