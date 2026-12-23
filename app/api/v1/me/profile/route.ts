import type { ZodError } from "zod";
import { requireUser } from "@/lib/auth/session";
import { databaseConfigured } from "@/lib/db";
import { databaseFailed, noDatabase, profileAnswer } from "@/lib/profile/answers";
import { profileDetailsSchema } from "@/lib/profile/details";
import { openProfile, saveProfile } from "@/lib/profile/saved";
import { USERNAME_REASONS } from "@/lib/profile/username";

/** The signed-in person's own username, name and about line. */
export async function GET() {
  const user = await requireUser();
  if (user instanceof Response) return user;

  if (!databaseConfigured()) return profileAnswer({ keptIn: "browser" });

  try {
    return profileAnswer({ keptIn: "account", profile: await openProfile(user.id) });
  } catch (error) {
    return databaseFailed(error);
  }
}

/** Saves the signed-in person's own profile. A username someone else has gets a 409. */
export async function PUT(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const body = profileDetailsSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: whyRefused(body.error) }, { status: 400 });

  if (!databaseConfigured()) return noDatabase();

  try {
    const saved = await saveProfile(user.id, body.data);
    if (saved === "taken") return Response.json({ error: USERNAME_REASONS.taken }, { status: 409 });
    return profileAnswer({ keptIn: "account", profile: saved });
  } catch (error) {
    return databaseFailed(error);
  }
}

/** Our own reason when a field breaks a rule. A body of the wrong shape gets a plain line, not Zod's words. */
function whyRefused(error: ZodError): string {
  const [issue] = error.issues;
  return issue.code === "invalid_type" ? "Check what you sent." : issue.message;
}
