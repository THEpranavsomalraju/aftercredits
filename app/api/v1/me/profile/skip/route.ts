import { requireUser } from "@/lib/auth/session";
import { answerWithProfile } from "@/lib/profile/answers";
import { giveRandomUsername } from "@/lib/profile/saved";

/** "Do this later" on the welcome step: gives the signed-in person a random username, unless they already have one. */
export async function POST() {
  const user = await requireUser();
  if (user instanceof Response) return user;

  return answerWithProfile(() => giveRandomUsername(user.id));
}
