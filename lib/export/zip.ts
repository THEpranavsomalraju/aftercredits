import { strToU8, zipSync } from "fflate";

// A path inside the zip: plain letters, digits, dots and dashes, in folders, never starting with a dot or a slash.
const SAFE_PATH = /^[A-Za-z0-9][A-Za-z0-9.-]*(\/[A-Za-z0-9][A-Za-z0-9.-]*)*$/;

/** True when a path is safe to unpack anywhere: it cannot climb out of the folder or hide a file. */
export function isSafeZipPath(path: string): boolean {
  return SAFE_PATH.test(path) && !path.includes("..");
}

/**
 * Packs text files into one zip, as bytes. `files` maps each path inside the
 * zip to its text. `when` is the date stamped on every file. Throws on a path
 * that is not safe, so a mistake in naming can never reach someone's disk.
 */
export function zipFiles(files: Record<string, string>, when: Date): Uint8Array {
  const packed: Record<string, Uint8Array> = {};
  for (const [path, text] of Object.entries(files)) {
    if (!isSafeZipPath(path)) throw new Error("Unsafe file name in the download.");
    packed[path] = strToU8(text);
  }
  return zipSync(packed, { mtime: when });
}
