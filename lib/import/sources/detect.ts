import { unzipSync } from "fflate";
import { APP_NAME, EXPORT_JSON_NAME, IMPORT_MAX_UNZIPPED_BYTES, IMPORT_MAX_ZIP_BYTES } from "@/lib/config";
import { expectedFile, readPickedFiles, readWholeExport, unzipExport, type PickedFile } from "@/lib/import/files";
import { ImportError } from "@/lib/letterboxd/parse";
import { readHalationJson } from "./halation";
import { isImdbTable, readImdbRatings } from "./imdb";
import { isPlainTable, readPlainCsv } from "./plain-csv";
import { readTable } from "./table";
import type { ChosenFile, SourceKind } from "./types";

// Working out what a chosen file is, without asking. The file is told by what is in it, never by its name.
// Everything here runs in the person's browser: the file itself is never sent anywhere.

const BYTES_PER_MB = 1024 * 1024;

/** The one message for a file we cannot place. It names everything we can read. */
export const NOT_RECOGNISED = `We could not tell what that file is. Choose an export zip from Letterboxd, a ratings CSV from IMDb, a ${APP_NAME} download, or a CSV file with a column of film titles.`;

/**
 * What is wrong with a chosen file before it is opened, in words we can show, or null when it is worth
 * opening. It runs before the file is read into memory, so a huge file is turned away without loading it.
 */
export function problemWithChosenFile(file: { size: number }): string | null {
  if (file.size === 0) return "That file is empty. Download it again from where it came from.";
  if (file.size > IMPORT_MAX_ZIP_BYTES) {
    return `That file is over ${IMPORT_MAX_ZIP_BYTES / BYTES_PER_MB} MB. A file of films is much smaller.`;
  }
  return null;
}

/** Every zip file starts with the letters PK. */
function isZip(bytes: Uint8Array): boolean {
  return bytes.length > 3 && bytes[0] === 0x50 && bytes[1] === 0x4b;
}

/** The names of the files in a zip. Nothing is unpacked. Throws an ImportError when it is not a zip we can read. */
function namesInZip(zip: Uint8Array): string[] {
  const names: string[] = [];
  try {
    unzipSync(zip, {
      filter(file) {
        names.push(file.name);
        return false;
      },
    });
  } catch {
    throw new ImportError(NOT_RECOGNISED);
  }
  return names;
}

/** One named file from a zip, as text. No other file is unpacked, and a file over the size limit is refused. */
function textFromZip(zip: Uint8Array, name: string): string {
  let unzipped: Record<string, Uint8Array>;
  try {
    unzipped = unzipSync(zip, {
      filter(file) {
        if (file.name !== name) return false;
        if (file.originalSize > IMPORT_MAX_UNZIPPED_BYTES) throw new ImportError("That download is too large to read.");
        return true;
      },
    });
  } catch (error) {
    throw error instanceof ImportError ? error : new ImportError(NOT_RECOGNISED);
  }
  const bytes = unzipped[name];
  // Checked again on the real size, in case the zip lied about it.
  if (!bytes || bytes.byteLength > IMPORT_MAX_UNZIPPED_BYTES) throw new ImportError("That download is too large to read.");
  return decodeText(bytes);
}

/**
 * Bytes as text. Files are nearly always UTF-8. Older ratings files from IMDb are said to be
 * Windows-1252, so bytes that are not UTF-8 are read that way and accented titles still come out right.
 */
export function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Where our JSON file is in a zip: at the top, or one folder down when someone zipped the unpacked folder again. */
function jsonNameIn(names: string[]): string | undefined {
  return names.find((name) => name === EXPORT_JSON_NAME) ?? names.find((name) => name.endsWith(`/${EXPORT_JSON_NAME}`));
}

/** Which kind of file this is, or null when it is none we read. */
export function detectSource(bytes: Uint8Array): SourceKind | null {
  if (isZip(bytes)) {
    const names = namesInZip(bytes);
    if (jsonNameIn(names)) return "halation";
    // The files a Letterboxd export is known by: see expectedFile in lib/import/files.ts.
    if (names.some((name) => expectedFile(name) !== null)) return "letterboxd";
    return null;
  }

  const text = decodeText(bytes.subarray(0, 4096)).replace(/^\ufeff/, "").trimStart();
  // Our download unzipped: the JSON file picked on its own.
  if (text.startsWith("{")) return "halation";

  // Only the first line is needed to know a CSV file, so only the start is read here.
  const table = readTable(text.split(/\r?\n/)[0] ?? "");
  if (isImdbTable(table)) return "imdb";
  if (isPlainTable(table)) return "csv";
  return null;
}

/**
 * Reads a chosen file, whatever kind it is. Throws an ImportError, with a message safe to show,
 * when it is none of the kinds we read or has nothing in it.
 */
export function readChosenFile(bytes: Uint8Array): ChosenFile {
  if (bytes.byteLength > IMPORT_MAX_ZIP_BYTES) throw new ImportError(`That file is over ${IMPORT_MAX_ZIP_BYTES / BYTES_PER_MB} MB.`);

  const kind = detectSource(bytes);
  switch (kind) {
    case "letterboxd":
      return fromLetterboxd(readWholeExport(unzipExport(bytes)));
    case "halation":
      return readHalationJson(isZip(bytes) ? textFromZip(bytes, jsonNameIn(namesInZip(bytes)) ?? EXPORT_JSON_NAME) : decodeText(bytes));
    case "imdb":
      return readImdbRatings(readTable(decodeText(bytes)));
    case "csv":
      return readPlainCsv(readTable(decodeText(bytes)));
    default:
      throw new ImportError(NOT_RECOGNISED);
  }
}

/** A Letterboxd export, read the way lib/import/files.ts reads it, as a chosen file. */
function fromLetterboxd(whole: ChosenFile["whole"]): ChosenFile {
  return { kind: "letterboxd", whole, about: ["This is an export from Letterboxd."] };
}

/** How many loose files are opened to see what they are, when none has a name we know. */
const FILES_TO_LOOK_AT = 5;

/** The last part of a path, in lower case: "My Folder/Ratings.csv" gives "ratings.csv". */
const baseName = (path: string) => (path.split(/[\\/]/).pop() ?? "").toLowerCase();

async function bytesOf(one: PickedFile): Promise<Uint8Array> {
  const wrong = problemWithChosenFile(one.file);
  if (wrong) throw new ImportError(wrong);
  return new Uint8Array(await one.file.arrayBuffer());
}

/**
 * Reads whatever a person chose or dropped, however it arrived: one file, several loose files,
 * or a folder. This is the one way in for the import screen.
 *
 * - A zip is opened and told by what is in it: our own download, or a Letterboxd export.
 * - Our own JSON file, on its own or in the unzipped folder, is our download.
 * - Files with the names a Letterboxd export uses are read as that export, loose or in a folder.
 *   The one exception is a single file whose header says it is from IMDb, because IMDb also
 *   calls its ratings file ratings.csv.
 * - Anything else is told by its contents: an IMDb ratings file, or a plain CSV with a title column.
 *
 * Throws an ImportError, with a message safe to show, when nothing chosen can be used.
 */
export async function readPicked(picked: PickedFile[]): Promise<ChosenFile> {
  const zip = picked.find((one) => baseName(one.path).endsWith(".zip"));
  if (zip) return readChosenFile(await bytesOf(zip));

  const ours = picked.find((one) => baseName(one.path) === EXPORT_JSON_NAME);
  if (ours) return readChosenFile(await bytesOf(ours));

  if (picked.some((one) => expectedFile(one.path) !== null)) {
    if (picked.length === 1) {
      const bytes = await bytesOf(picked[0]);
      if (detectSource(bytes) === "imdb") return readChosenFile(bytes);
    }
    return fromLetterboxd(await readPickedFiles(picked));
  }

  for (const one of picked.slice(0, FILES_TO_LOOK_AT)) {
    const bytes = await bytesOf(one);
    if (detectSource(bytes) !== null) return readChosenFile(bytes);
  }
  throw new ImportError(NOT_RECOGNISED);
}
