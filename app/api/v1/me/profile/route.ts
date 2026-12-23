import { requireUser } from "@/lib/auth/session";
import { databaseConfigured } from "@/lib/db";
import { answerWith } from "@/lib/profile/answers";
import { profileDetailsSchema, type ProfileAnswer } from "@/lib/profile/details";
import { openProfile, saveProfile } from "@/lib/profile/saved";

/** The signed-in person's own profile. */
export async function GET() {
  const user = await requireUser();
  if (user instanceof Response) return user;

  if (!databaseConfigured()) return Response.json({ keptIn: "browser" } satisfies ProfileAnswer);
  return answerWith(() => openProfile(user.id));
}

/** Saves the signed-in person's own profile. A username someone else has gets a 409. */
export async function PUT(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const body = profileDetailsSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    // Our own reason when a field breaks a rule. A body of the wrong shape gets a plain line, not Zod's words.
    const [issue] = body.error.issues;
    return Response.json({ error: issue.code === "invalid_type" ? "Check what you sent." : issue.message }, { status: 400 });
  }
  return answerWith(() => saveProfile(user.id, body.data));
}
