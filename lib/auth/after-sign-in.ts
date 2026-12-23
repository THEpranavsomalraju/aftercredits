import { databaseConfigured, logDatabaseFailure } from "@/lib/db";
import { openProfile } from "@/lib/profile/saved";
import { afterWelcomePath, welcomePath } from "./paths";

/**
 * Where to send a person who has just signed in: the welcome step until they have a username, and after that
 * straight to the page they were going to. The first sign-in makes their row in the database.
 *
 * - With no database the profile is in the browser, which only the welcome step can read. So everyone goes there,
 *   and it sends a person who has a profile straight on.
 * - When the database does not answer, the person still gets in. A new person is sent to the welcome step
 *   by WelcomeGate, once the database answers again.
 */
export async function afterSignInPath(userId: string, next: string | null | undefined): Promise<string> {
  if (!databaseConfigured()) return welcomePath(next);

  try {
    return (await openProfile(userId)) ? afterWelcomePath(next) : welcomePath(next);
  } catch (error) {
    logDatabaseFailure(error);
    return afterWelcomePath(next);
  }
}
