import "server-only";
import { answerWith, refuse } from "@/lib/api/answers";
import { PROFILE_PICTURE_CACHE_SECONDS, PROFILE_PICTURE_MAX_BYTES } from "@/lib/config";
import { KEPT_PICTURE_TYPE, type KeptPicture, type PictureRefusal } from "./picture";
import { NOT_A_PICTURE, PICTURE_TOO_LARGE, pictureTooBig } from "./picture-wire";

// What the picture routes answer, in one place so they all say it the same way.

/**
 * The line for a picture that is not there. A person with no picture, a username nobody has, a person a block
 * stands between and a person who hid their page from visitors all get this same answer.
 */
export function pictureNotFound(): Response {
  return refuse(404, "That picture wasn’t found.");
}

/** The answer for a file that was refused, with the line that says what to choose instead. */
export function refusePicture(why: PictureRefusal): Response {
  if (why === "too-big") return refuse(400, pictureTooBig(PROFILE_PICTURE_MAX_BYTES));
  return refuse(400, why === "too-large" ? PICTURE_TOO_LARGE : NOT_A_PICTURE);
}

/**
 * A picture as a browser is sent it. `asked` is the `?v=` of the address. When it names the picture as it is
 * now, the reader's own browser may keep it: a changed picture has another address. Otherwise it is not kept.
 *
 * Never kept by anything between the server and the reader ("private"), because who may be shown a picture
 * depends on who asks. The bytes are a file the server made, and a browser is told to draw them as that and
 * nothing else.
 */
export function pictureResponse(picture: KeptPicture, asked: string | null): Response {
  return new Response(new Uint8Array(picture.image), {
    headers: {
      "Content-Type": KEPT_PICTURE_TYPE,
      "Content-Length": String(picture.image.length),
      "Cache-Control": asked === picture.version ? `private, max-age=${PROFILE_PICTURE_CACHE_SECONDS}, immutable` : "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}

/**
 * Runs a read or a write of a picture and gives its answer. See answerWith in lib/api/answers.ts. An answer that
 * is not a picture is never kept by anything: it depends on who asked, and on what they have now.
 */
export async function answerWithPicture(work: () => Promise<Response>): Promise<Response> {
  const answer = await answerWith("Pictures can’t be saved on this copy yet.", work);
  if (!answer.headers.has("Cache-Control")) answer.headers.set("Cache-Control", "private, no-store");
  return answer;
}
