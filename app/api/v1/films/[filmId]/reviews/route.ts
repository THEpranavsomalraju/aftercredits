import { check } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { refuseOverLimit } from "@/lib/limits";
import { answerWithReviews } from "@/lib/reviews/answers";
import { publicReviewsOf } from "@/lib/reviews/saved";
import { reviewsRequestSchema, type ReviewsAnswer } from "@/lib/reviews/wire";

type Context = { params: Promise<{ filmId: string }> };

/**
 * One page of a film's reviews, as the signed-in person may read them: the newest watch day first.
 * `?tab=` is "reviews" or "thoughts" (#44), and Reviews when it is not said. `?after=` is the `next` of the page before. The film is "tmdb-" and its TMDB id. A film we do not have
 * answers an empty list, and TMDB is never asked.
 */
export async function GET(request: Request, { params }: Context) {
  // 1. Who is asking? Signed out gets a 401. Reviews are for signed-in people only, for the beta.
  const reader = await requireUser();
  if (reader instanceof Response) return reader;

  // Are they over the limit for reading reviews? A 429 that says when to try again.
  const over = await refuseOverLimit("reviews-read", reader.id);
  if (over) return over;

  // 2. Is what they sent valid? This covers the address and the cursor.
  const asked = check(reviewsRequestSchema, {
    filmId: (await params).filmId,
    tab: new URL(request.url).searchParams.get("tab") ?? undefined,
    after: new URL(request.url).searchParams.get("after") ?? undefined,
  });
  if (asked instanceof Response) return asked;

  // 3. Read, as reader.id. What they may not read is not in the answer, and nothing says it was left out.
  return answerWithReviews(async () => {
    return Response.json((await publicReviewsOf(asked.filmId, reader.id, asked.tab, asked.after)) satisfies ReviewsAnswer);
  });
}
