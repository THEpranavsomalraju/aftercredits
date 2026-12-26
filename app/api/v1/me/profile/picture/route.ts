import { CHECK_WHAT_YOU_SENT, check, refuse } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { PROFILE_PICTURE_MAX_BYTES } from "@/lib/config";
import { refuseOverLimit } from "@/lib/limits";
import { makeKeptPicture } from "@/lib/profile/picture";
import { answerWithPicture, pictureNotFound, pictureResponse, refusePicture } from "@/lib/profile/picture-answers";
import { myPicture, myPictureVersion, removePicture, savePicture } from "@/lib/profile/picture-saved";
import { PICTURE_FIELD, pictureFormSchema, type PictureAnswer } from "@/lib/profile/picture-wire";

// The signed-in person's own profile picture (#371). Whose picture it is comes from the sign-in and from nowhere
// else, so nobody can read, set or remove another person's here.

/** Room for the form around the file: its boundary lines and the file's name. */
const FORM_OVERHEAD_BYTES = 4096;

/** The person's own picture, as a WebP file. A 404 when they have none. */
export async function GET(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("me-read", user.id);
  if (over) return over;

  return answerWithPicture(async () => {
    const picture = await myPicture(user.id);
    return picture ? pictureResponse(picture, new URL(request.url).searchParams.get("v")) : pictureNotFound();
  });
}

/**
 * Saves a picture in place of any the person had. It takes a form with one file, reads the file as lib/profile/picture.ts
 * says, and keeps the picture the server made from it. The answer is what the database now holds.
 */
export async function PUT(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("picture-write", user.id);
  if (over) return over;

  // A body that says it is far too long is refused before any of it is read.
  if (Number(request.headers.get("Content-Length")) > PROFILE_PICTURE_MAX_BYTES + FORM_OVERHEAD_BYTES) return refusePicture("too-big");
  const form = await request.formData().catch(() => null);
  if (form === null) return refuse(400, CHECK_WHAT_YOU_SENT);
  // Two files under the one name are not one picture.
  if (form.getAll(PICTURE_FIELD).length > 1) return refuse(400, CHECK_WHAT_YOU_SENT);
  const sent = check(pictureFormSchema, Object.fromEntries(form));
  if (sent instanceof Response) return sent;

  const picture = await makeKeptPicture(new Uint8Array(await sent[PICTURE_FIELD].arrayBuffer()));
  if (typeof picture === "string") return refusePicture(picture);

  return answerWithPicture(async () => Response.json({ picture: await savePicture(user.id, picture) } satisfies PictureAnswer));
}

/** Removes the person's picture. Their initial is drawn from then on. Removing none changes nothing and answers the same. */
export async function DELETE() {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("picture-write", user.id);
  if (over) return over;

  return answerWithPicture(async () => {
    await removePicture(user.id);
    return Response.json({ picture: await myPictureVersion(user.id) } satisfies PictureAnswer);
  });
}
