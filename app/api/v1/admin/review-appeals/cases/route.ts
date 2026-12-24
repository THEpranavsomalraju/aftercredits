import { answerWithAdmin } from "@/lib/admin/answers";
import { requireAdmin } from "@/lib/admin/session";
import { refuseOverLimit } from "@/lib/limits";
import { overturnedCases } from "@/lib/reviews/check/appeals";
import type { OverturnedCasesAnswer } from "@/lib/reviews/check/wire";

/**
 * Every ruling that overturned the check (#44), as test cases in the shape of scripts/review-check/reviews.json,
 * so a changed prompt can be run against them before it is released (scripts/review-check/run.mjs --set).
 * Admins only: anyone else gets a 404.
 *
 * The answer holds real people's public reviews. Save it outside the repository, and never commit it.
 */
export async function GET() {
  const admin = await requireAdmin();
  const over = await refuseOverLimit("admin", admin.id);
  if (over) return over;

  return answerWithAdmin(async () => {
    const answer: OverturnedCasesAnswer = {
      about: "Public reviews the review check put in Thoughts and a person moved to Reviews. Real people's words: never commit this file.",
      reviews: await overturnedCases(),
    };
    return Response.json(answer);
  });
}
