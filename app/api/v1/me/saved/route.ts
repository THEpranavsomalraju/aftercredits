import { requireUser } from "@/lib/auth/session";
import { databaseConfigured } from "@/lib/db";
import { refuseOverLimit } from "@/lib/limits";
import { answerWithSaved } from "@/lib/saved/answers";
import { listSavedFilms } from "@/lib/saved/database";
import type { SavedAnswer } from "@/lib/saved/wire";

/**
 * Everything the signed-in person has under "Want to watch", newest saved first, and whose list it is.
 * On a copy of the site with no database it says the browser keeps the list, and the browser then does.
 * There is no way to ask for another person's: the list read is always the one of whoever is signed in.
 */
export async function GET() {
  const user = await requireUser();
  if (user instanceof Response) return user;

  if (!databaseConfigured()) return Response.json({ keptIn: "browser" } satisfies SavedAnswer);

  const over = await refuseOverLimit("me-read", user.id);
  if (over) return over;

  return answerWithSaved(async () => {
    const answer: SavedAnswer = { keptIn: "account", person: user.id, films: await listSavedFilms(user.id) };
    return Response.json(answer);
  });
}
