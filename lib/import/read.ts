import { IMPORT_MAX_ZIP_BYTES } from "@/lib/config";
import { ImportError, parseLetterboxdExport, type ParsedExport } from "@/lib/letterboxd/parse";

// Reading the file a person picked. It is read in their browser: the zip itself is never sent anywhere.

const BYTES_PER_MB = 1024 * 1024;

/** The parts of a picked file we look at before opening it. A browser File has both. */
export type PickedFile = { name: string; size: number };

/**
 * What is wrong with a picked file, in words we can show, or null when it is worth opening.
 * This runs before the file is read into memory, so a huge file is turned away without loading it.
 */
export function problemWithFile(file: PickedFile): string | null {
  if (!file.name.toLowerCase().endsWith(".zip")) {
    return "That is not a zip file. Choose the export from Letterboxd as it came, without unzipping it.";
  }
  if (file.size === 0) return "That file is empty. Download your export from Letterboxd again.";
  if (file.size > IMPORT_MAX_ZIP_BYTES) {
    return `That file is over ${IMPORT_MAX_ZIP_BYTES / BYTES_PER_MB} MB. A Letterboxd export is much smaller.`;
  }
  return null;
}

/**
 * Reads an export's bytes into plain data. Throws an ImportError, with a message
 * that is safe to show, when the file is not an export or has no films in it.
 */
export function readExport(zip: Uint8Array): ParsedExport {
  const parsed = parseLetterboxdExport(zip);
  if (parsed.films.length === 0) {
    throw new ImportError("That export has no films in it, so there is nothing to bring over.");
  }
  return parsed;
}
