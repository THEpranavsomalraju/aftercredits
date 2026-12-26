import { NO_ANSWER, refusal } from "@/lib/api/ask";
import { MY_PICTURE_ROUTE, PICTURE_FIELD, PICTURE_NOT_REMOVED, PICTURE_NOT_SAVED, pictureAnswerSchema } from "./picture-wire";

// The browser's half of a person's own profile picture (#371): the two requests the chooser sends
// (components/profile-picture.tsx). Whose picture it is, the server takes from the sign-in.

/** What came of a save or a removal: the picture the account now has, or why not, in words for the person. */
export type PictureResult = { ok: true; picture: string | null } | { ok: false; reason: string };

/** Sends one request and reads the answer. Never throws: a lost connection, or an answer that makes no sense, is no answer. */
async function send(method: "PUT" | "DELETE", otherwise: string, body?: FormData): Promise<PictureResult> {
  try {
    const response = await fetch(MY_PICTURE_ROUTE, { method, ...(body && { body }) });
    const answer: unknown = await response.json();
    if (!response.ok) return { ok: false, reason: refusal(answer) ?? otherwise };
    return { ok: true, picture: pictureAnswerSchema.parse(answer).picture };
  } catch {
    return { ok: false, reason: NO_ANSWER };
  }
}

/** Saves the square the person framed as their picture. The server makes the kept picture from it. */
export function sendPicture(square: Blob): Promise<PictureResult> {
  const form = new FormData();
  form.set(PICTURE_FIELD, square, "picture.png");
  return send("PUT", PICTURE_NOT_SAVED, form);
}

/** Removes the person's picture. */
export function sendPictureRemoval(): Promise<PictureResult> {
  return send("DELETE", PICTURE_NOT_REMOVED);
}
