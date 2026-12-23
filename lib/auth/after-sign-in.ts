import { databaseConfigured, logDatabaseFailure } from "@/lib/db";
import { openProfile } from "@/lib/profile/saved";
import { afterWelcomePath, welcomePath } from "./paths";

/**
 * Where to send a person who has just signed in: the welcome step until they have a username, and after that
 * straight to the page they were going to. With no database only the browser knows whether they have one, so
 * everyone goes to the welcome step, which sends a person who does straight on.
 */
export async function afterSignInPath(userId: string, next: string | null | undefined): Promise<string> {
  if (!databaseConfigured()) return welcomePath(next);

  try {
    return (await openProfile(userId)) ? afterWelcomePath(next) : welcomePath(next);
  } catch (error) {
    // They still get in. WelcomeGate sends a new person to the welcome step once the database answers again.
    logDatabaseFailure(error);
    return afterWelcomePath(next);
  }
}
