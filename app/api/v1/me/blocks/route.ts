import { requireUser } from "@/lib/auth/session";
import { databaseConfigured } from "@/lib/db";
import { refuseOverLimit } from "@/lib/limits";
import { answerWithBlocks } from "@/lib/people/answers";
import { listBlocks } from "@/lib/people/blocks";
import type { BlocksAnswer } from "@/lib/people/wire";

/**
 * Everyone the signed-in person has blocked, newest block first, and whose list it is.
 * On a copy of the site with no database it says so: there is nobody to block there.
 *
 * There is no way to ask who another person has blocked, and no route anywhere says who has blocked a person or
 * whether anyone has: the list read is always the one of whoever is signed in.
 */
export async function GET() {
  const user = await requireUser();
  if (user instanceof Response) return user;

  if (!databaseConfigured()) return Response.json({ keptIn: "browser" } satisfies BlocksAnswer, { headers: { "Cache-Control": "private, no-store" } });

  const over = await refuseOverLimit("me-read", user.id);
  if (over) return over;

  return answerWithBlocks(async () => {
    const answer: BlocksAnswer = { keptIn: "account", person: user.id, blocked: await listBlocks(user.id) };
    return Response.json(answer);
  });
}
