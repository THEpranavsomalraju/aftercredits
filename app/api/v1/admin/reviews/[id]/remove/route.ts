import { recordAdminAction } from "@/lib/admin/actions";
import { answerWithAdmin, reviewNotFound } from "@/lib/admin/answers";
import { removeReview } from "@/lib/admin/saved";
import { requireAdmin } from "@/lib/admin/session";
import { refuseOverLimit } from "@/lib/limits";
import { adminIdSchema, type RemovedReviewAnswer } from "@/lib/admin/wire";
import { check } from "@/lib/api/answers";

type Context = { params: Promise<{ id: string }> };

/**
 * Takes a review's words down, so that only its writer can read them. Admins only: anyone else gets a 404.
 * The log and its rating stay. Removing one that is removed already changes nothing and answers the same.
 */
export async function POST(_request: Request, { params }: Context) {
  const admin = await requireAdmin();
  const over = await refuseOverLimit("admin", admin.id);
  if (over) return over;

  const review = check(adminIdSchema, await params);
  if (review instanceof Response) return review;

  return answerWithAdmin(async () => {
    const removed = await removeReview(review.id);
    if (!removed) return reviewNotFound();
    if (removed.made) recordAdminAction(admin.id, { action: "remove-review", review: removed.review.id });
    return Response.json({ review: removed.review } satisfies RemovedReviewAnswer);
  });
}
