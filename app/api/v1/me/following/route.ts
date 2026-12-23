import { requireUser } from "@/lib/auth/session";
import { databaseConfigured } from "@/lib/db";
import { refuseOverLimit } from "@/lib/limits";
import { answerWithFollows } from "@/lib/people/answers";
import { listFollowing } from "@/lib/people/follows";
import type { FollowingAnswer } from "@/lib/people/wire";

/**
 * Everyone the signed-in person follows, newest follow first, and whose list it is.
 * On a copy of the site with no database it says so, and a follow is then kept only in the page.
 *
 * There is no way to ask who another person follows, and no route anywhere says who follows a person or how
 * many do: the list read is always the one of whoever is signed in.
 */
export async function GET() {
  const user = await requireUser();
  if (user instanceof Response) return user;

  if (!databaseConfigured()) return Response.json({ keptIn: "browser" } satisfies FollowingAnswer);

  const over = await refuseOverLimit("me-read", user.id);
  if (over) return over;

  return answerWithFollows(async () => {
    const answer: FollowingAnswer = { keptIn: "account", person: user.id, following: await listFollowing(user.id) };
    return Response.json(answer);
  });
}
