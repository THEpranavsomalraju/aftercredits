import { answerWith, check, sentBody } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { refuseOverLimit } from "@/lib/limits";
import { setHiddenFromVisitors } from "@/lib/profile/hidden";
import { hiddenFromVisitorsSchema, type HiddenFromVisitorsAnswer } from "@/lib/profile/visitors";

/**
 * Turns "Hide my profile from people without an account" on or off for the signed-in person (#321). The answer
 * is what the database now holds.
 */
export async function PUT(request: Request) {
  // Whose profile it is comes from the sign-in and from nowhere else, so nobody can hide or open another person's.
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("profile-write", user.id);
  if (over) return over;

  const body = check(hiddenFromVisitorsSchema, await sentBody(request));
  if (body instanceof Response) return body;

  return answerWith("Profiles can’t be saved on this copy yet.", async () => {
    const hiddenFromVisitors = await setHiddenFromVisitors(user.id, body.hiddenFromVisitors);
    return Response.json({ hiddenFromVisitors } satisfies HiddenFromVisitorsAnswer);
  });
}
