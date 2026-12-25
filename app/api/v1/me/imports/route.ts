import { requireUser } from "@/lib/auth/session";
import { databaseConfigured } from "@/lib/db";
import { answerWithImports } from "@/lib/import/record-answers";
import { listImportRecords } from "@/lib/import/record-database";
import type { ImportsAnswer } from "@/lib/import/record-wire";
import { refuseOverLimit } from "@/lib/limits";

/**
 * What the signed-in person's newest imports added, newest first, and whose they are: the account's own record of
 * each (#358). Account and the import screen read it to offer the undo of an import this browser did not run.
 * On a copy of the site with no database it says the browser keeps them, and the browser then does.
 * There is no way to ask for another person's: the imports read are always those of whoever is signed in.
 */
export async function GET() {
  const user = await requireUser();
  if (user instanceof Response) return user;

  if (!databaseConfigured()) return Response.json({ keptIn: "browser" } satisfies ImportsAnswer);

  const over = await refuseOverLimit("me-read", user.id);
  if (over) return over;

  return answerWithImports(async () => {
    const answer: ImportsAnswer = { keptIn: "account", person: user.id, records: await listImportRecords(user.id) };
    return Response.json(answer);
  });
}
