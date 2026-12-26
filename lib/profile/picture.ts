import "server-only";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { PROFILE_PICTURE_MAX_BYTES, PROFILE_PICTURE_MAX_SIDE_PX, PROFILE_PICTURE_PX, PROFILE_PICTURE_QUALITY, PROFILE_PICTURE_TYPES } from "@/lib/config";

// Reads a file somebody sent as their profile picture (#371) and makes the one picture that is kept.
//
// NOTHING ABOUT THE FILE IS TRUSTED. Not its name, not the type it came with, and not that the browser cut it
// square: our own page does (components/profile-picture.tsx), and a request made by hand need not.
// - What kind of file it is comes from its first bytes, and only JPEG, PNG and WebP are opened.
// - Its size in bytes and in pixels is checked before it is opened whole.
// - It is then drawn again from its pixels as a new file: turned the way its camera held it, cut to a square
//   about its middle, made PROFILE_PICTURE_PX pixels wide and written as WebP. Only pixels cross over. Where
//   and when a photo was taken, the camera, and anything else a file carries beside its pixels are not in the
//   new file, because nothing copies them.

export type PictureKind = (typeof PROFILE_PICTURE_TYPES)[number];

/** Why a file was refused. The route has a line for each (lib/profile/picture-wire.ts). */
export type PictureRefusal = "not-a-picture" | "too-big" | "too-large";

/** The picture as it is kept: the bytes of a WebP file, and the name it goes by in its address. */
export type KeptPicture = { image: Buffer; version: string };

/** The type every kept picture is sent as. */
export const KEPT_PICTURE_TYPE = "image/webp";

/** The kind of file these bytes begin as, or null when it is none of the three. */
export function kindOf(file: Uint8Array): PictureKind | null {
  const starts = (bytes: number[], at = 0) => bytes.every((byte, index) => file[at + index] === byte);
  if (starts([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  // "RIFF", four bytes of length, then "WEBP".
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return null;
}

/** What the library calls each kind, to check that it read the file as the kind its first bytes said. */
const READ_AS: Record<PictureKind, string> = { "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp" };

/**
 * Makes the kept picture from a file, or says why the file is refused. Never throws for a bad file: text with a
 * picture's name, half a picture and a picture of another kind are all "not-a-picture".
 */
export async function makeKeptPicture(file: Uint8Array): Promise<KeptPicture | PictureRefusal> {
  if (file.length > PROFILE_PICTURE_MAX_BYTES) return "too-big";
  const kind = kindOf(file);
  if (kind === null) return "not-a-picture";

  try {
    // A picture with more pixels than this is refused by the library itself, before it is opened whole.
    const open = () => sharp(file, { limitInputPixels: PROFILE_PICTURE_MAX_SIDE_PX ** 2, failOn: "error" });
    const { format, width, height } = await open().metadata();
    if (format !== READ_AS[kind] || !width || !height) return "not-a-picture";
    if (width > PROFILE_PICTURE_MAX_SIDE_PX || height > PROFILE_PICTURE_MAX_SIDE_PX) return "too-large";

    const image = await open()
      // Turned as the camera's note says, before that note is left behind with the rest.
      .rotate()
      .resize(PROFILE_PICTURE_PX, PROFILE_PICTURE_PX, { fit: "cover", position: "centre" })
      // No withMetadata(): the new file has pixels and nothing else.
      .webp({ quality: PROFILE_PICTURE_QUALITY })
      .toBuffer();
    return { image, version: createHash("sha256").update(image).digest("hex").slice(0, 16) };
  } catch (error) {
    // The library's own word for a picture with too many pixels.
    if (error instanceof Error && /pixel limit/i.test(error.message)) return "too-large";
    return "not-a-picture";
  }
}
