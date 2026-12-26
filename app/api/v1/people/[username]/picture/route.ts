import { sessionClaims } from "@/lib/auth/session";
import { refuseOverLimit } from "@/lib/limits";
import { personSchema } from "@/lib/people/shown";
import { answerWithPicture, pictureNotFound, pictureResponse } from "@/lib/profile/picture-answers";
import { pictureFor, pictureForVisitors } from "@/lib/profile/picture-saved";

type Context = { params: Promise<{ username: string }> };

/**
 * A person's profile picture (#371), as a WebP file.
 *
 * IT IS OPEN TO A VISITOR WHO IS NOT SIGNED IN, because a person's public page (app/visitor) shows it. Who gets
 * a picture follows the rest of the profile (lib/profile/picture-saved.ts):
 * - A signed-in reader gets it unless a block stands between the two, in either direction.
 * - A visitor gets it unless the person hid their page from visitors.
 *
 * A person with no picture, a username nobody has, text that could never be a username and a person the reader
 * may not be shown all answer the same 404, so nobody can learn from it that they were blocked.
 */
export async function GET(request: Request, { params }: Context) {
  // Who is reading comes from the sign-in, checked by its signature or by Supabase's server. Nobody is a visitor.
  const reader = (await sessionClaims())?.sub ?? null;

  const over = reader === null ? await refuseOverLimit("picture-read-signed-out", null) : await refuseOverLimit("picture-read", reader);
  if (over) return over;

  const person = personSchema.safeParse(await params);

  return answerWithPicture(async () => {
    if (!person.success) return pictureNotFound();
    const picture = reader === null ? await pictureForVisitors(person.data.username) : await pictureFor(reader, person.data.username);
    return picture ? pictureResponse(picture, new URL(request.url).searchParams.get("v")) : pictureNotFound();
  });
}
