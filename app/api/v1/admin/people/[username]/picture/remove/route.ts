import { recordAdminAction } from "@/lib/admin/actions";
import { answerWithAdmin } from "@/lib/admin/answers";
import { requireAdmin } from "@/lib/admin/session";
import type { RemovedPictureAnswer } from "@/lib/admin/wire";
import { refuseOverLimit } from "@/lib/limits";
import { personNotFound } from "@/lib/people/answers";
import { personSchema } from "@/lib/people/shown";
import { removePictureOf } from "@/lib/profile/picture-saved";

type Context = { params: Promise<{ username: string }> };

/**
 * Deletes a person's profile picture (#371), so their initial is drawn again. Admins only: anyone else gets a 404.
 * The rest of the profile stays, and the person can add another. Removing from a person who has none changes
 * nothing and answers the same.
 */
export async function POST(_request: Request, { params }: Context) {
  const admin = await requireAdmin();
  const over = await refuseOverLimit("admin", admin.id);
  if (over) return over;

  const person = personSchema.safeParse(await params);

  return answerWithAdmin(async () => {
    if (!person.success) return personNotFound();
    const removed = await removePictureOf(person.data.username);
    if (!removed) return personNotFound();
    if (removed.removed) recordAdminAction(admin.id, { action: "remove-picture", person: removed.person });
    return Response.json({ person: { username: person.data.username, picture: null } } satisfies RemovedPictureAnswer);
  });
}
