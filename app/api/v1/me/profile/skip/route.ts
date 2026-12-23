import { requireUser } from "@/lib/auth/session";
import { databaseConfigured } from "@/lib/db";
import { databaseFailed, noDatabase, profileAnswer } from "@/lib/profile/answers";
import { giveRandomUsername } from "@/lib/profile/saved";

/**
 * "Do this later" on the welcome step. Gives the signed-in person a random username, so nobody is without one.
 * It takes no input. A person who already has a username keeps it.
 */
export async function POST() {
  const user = await requireUser();
  if (user instanceof Response) return user;

  if (!databaseConfigured()) return noDatabase();

  try {
    return profileAnswer({ keptIn: "account", profile: await giveRandomUsername(user.id) });
  } catch (error) {
    return databaseFailed(error);
  }
}
