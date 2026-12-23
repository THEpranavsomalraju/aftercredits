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
  if (!body.success) return Response.json({ error: body.error.issues[0].message }, { status: 400 });

  if (!databaseConfigured()) return noDatabase();

  try {
    const outcome = await saveProfile(user.id, body.data);
    if (outcome === "taken") return Response.json({ error: USERNAME_REASONS.taken }, { status: 409 });
    return profileAnswer({ keptIn: "account", profile: body.data });
  } catch (error) {
    return databaseFailed(error);
  }
}
