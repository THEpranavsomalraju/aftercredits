import { check } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { refuseOverLimit } from "@/lib/limits";
import { answerWithReviews, reviewNotFound } from "@/lib/reviews/answers";
import { reviewFor } from "@/lib/reviews/saved";
import { reviewRequestSchema, type ReviewAnswer } from "@/lib/reviews/wire";

type Context = { params: Promise<{ id: string }> };

/**
 * One review: the signed-in person's own, or one they may read. Anything else is a 404, the same answer as a
 * review that does not exist.
 */
export async function GET(_request: Request, { params }: Context) {
  const reader = await requireUser();
  if (reader instanceof Response) return reader;

  const over = await refuseOverLimit("reviews-read", reader.id);
  if (over) return over;

  const asked = check(reviewRequestSchema, await params);
  if (asked instanceof Response) return asked;

  return answerWithReviews(async () => {
    const found = await reviewFor(asked.id, reader.id);
    if (!found) return reviewNotFound();
    return Response.json(found satisfies ReviewAnswer);
  });
}
