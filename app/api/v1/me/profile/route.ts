import { check, sentBody } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { databaseConfigured } from "@/lib/db";
import { refuseOverLimit } from "@/lib/limits";
import { answerWithProfile } from "@/lib/profile/answers";
import { profileDetailsSchema, type ProfileAnswer } from "@/lib/profile/details";
import { openProfile, saveProfile } from "@/lib/profile/saved";

/** The signed-in person's own profile. */
export async function GET() {
  const user = await requireUser();
  if (user instanceof Response) return user;

  if (!databaseConfigured()) return Response.json({ keptIn: "browser" } satisfies ProfileAnswer);

  const over = await refuseOverLimit("me-read", user.id);
  if (over) return over;

  return answerWithProfile(user.id, () => openProfile(user.id));
}

/** Saves the signed-in person's own profile. A username someone else has gets a 409. */
export async function PUT(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("profile-write", user.id);
  if (over) return over;

  const body = check(profileDetailsSchema, await sentBody(request));
  if (body instanceof Response) return body;

  return answerWithProfile(user.id, () => saveProfile(user.id, body));
}
