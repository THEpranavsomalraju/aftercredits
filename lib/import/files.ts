import { unzipSync } from "fflate";
import { IMPORT_MAX_LIST_FILES, IMPORT_MAX_UNZIPPED_BYTES, LISTS_MAX } from "@/lib/config";
import { filmKey, parseListFile, parseWatchlist, type ImportedList, type NamedFilm } from "@/lib/letterboxd/extras";
import { FILES, ImportError, parseExportFiles, type FileName, type ParsedExport } from "@/lib/letterboxd/parse";
import { problemWithFile } from "./read";

// Getting an export's files, however it arrived: as the zip, as the folder a browser
// made by unzipping the download, or as the loose CSV files from inside it.
//
// The same safety rules hold for all three. Only the expected names are read. A path
// is only ever compared with those names: it is never opened, joined or shown. The
// sizes are added up before anything is read into memory.

/** The file that holds the films saved for later. */
const SAVED_FILE = "watchlist.csv";
/** The folder with one CSV per list. */
const LISTS_FOLDER = "lists/";

const NOT_AN_EXPORT = "That is not a Letterboxd export. Choose the zip as it came, or the CSV files from inside it.";
const TOO_LARGE = "That export is too large to import.";

/** What a file in an export is, going by where it sits. Null is a file we do not read. */
export type ExpectedFile = { kind: "films"; name: FileName } | { kind: "saved" } | { kind: "list" } | null;

/**
 * What the file at `path` is. The path counts from the top of the export: "ratings.csv",
 * "lists/rewatch.csv". Only the top level and the lists folder are read, so entries in
 * folders such as deleted/ stay out, and so does anything with ".." in it.
 */
export function expectedFile(path: string): ExpectedFile {
  const lower = path.toLowerCase();
  const films = FILES.find((name) => name === lower);
  if (films) return { kind: "films", name: films };
  if (lower === SAVED_FILE) return { kind: "saved" };
  const inLists = lower.startsWith(LISTS_FOLDER) ? lower.slice(LISTS_FOLDER.length) : "";
  if (inLists.endsWith(".csv") && inLists.length > ".csv".length && !/[\\/]/.test(inLists)) return { kind: "list" };
  return null;
}

/** An export's files as text, sorted into what they are. */
export type ExportTexts = {
  films: Map<FileName, string>;
  /** The saved-for-later file, or null when the export has none. */
  saved: string | null;
  /** One text per list file, in the order of the file names. */
  lists: string[];
};

/** Sorts files into what they are. `files` holds a path from the top of the export and the file's bytes. */
function toTexts(files: { path: string; bytes: Uint8Array }[]): ExportTexts {
  const texts: ExportTexts = { films: new Map(), saved: null, lists: [] };
  const decoder = new TextDecoder("utf-8");
  let total = 0;
  for (const file of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    const expected = expectedFile(file.path);
    if (!expected) continue;
    // The real size is checked here too, in case a zip lied about it.
    total += file.bytes.byteLength;
    if (total > IMPORT_MAX_UNZIPPED_BYTES) throw new ImportError(TOO_LARGE);

    if (expected.kind === "films") texts.films.set(expected.name, decoder.decode(file.bytes));
    else if (expected.kind === "saved") texts.saved = decoder.decode(file.bytes);
    else if (texts.lists.length < IMPORT_MAX_LIST_FILES) texts.lists.push(decoder.decode(file.bytes));
  }
  return texts;
}

/** Unzips only the files we know, in memory, with a cap on the total size and on how many lists. */
export function unzipExport(zip: Uint8Array): ExportTexts {
  let total = 0;
  let lists = 0;
  let unzipped: Record<string, Uint8Array>;
  try {
    unzipped = unzipSync(zip, {
      // Called for each file before it is unpacked. Returning false skips it.
      filter(file) {
        const expected = expectedFile(file.name);
        if (!expected) return false;
        if (expected.kind === "list" && ++lists > IMPORT_MAX_LIST_FILES) return false;
        total += file.originalSize;
        if (total > IMPORT_MAX_UNZIPPED_BYTES) throw new ImportError(TOO_LARGE);
        return true;
      },
    });
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError("That file is not a zip we can read. Choose the export from Letterboxd as it came.");
  }
  return toTexts(Object.entries(unzipped).map(([path, bytes]) => ({ path, bytes })));
}

/** An export with everything in it: the films a person logged, the ones they saved for later, and their lists. */
export type WholeExport = ParsedExport & {
  /** The films saved for later, each once. */
  wanted: NamedFilm[];
  /** The lists that will be brought over. Never more than LISTS_MAX. */
  lists: ImportedList[];
};

/** Reads an export's texts into plain data. Throws an ImportError, safe to show, when there is nothing in them. */
export function readWholeExport(texts: ExportTexts): WholeExport {
  if (texts.films.size === 0 && texts.saved === null && texts.lists.length === 0) throw new ImportError(NOT_AN_EXPORT);

  const parsed = parseExportFiles(texts.films);
  const wanted = texts.saved === null ? [] : parseWatchlist(texts.saved);
  const readable = texts.lists.flatMap((text) => parseListFile(text) ?? []);
  const lists = readable.slice(0, LISTS_MAX);
  if (parsed.films.length === 0 && wanted.length === 0 && lists.length === 0) {
    throw new ImportError("That export has no films in it, so there is nothing to bring over.");
  }

  const warnings = [...parsed.warnings];
  const unreadable = texts.lists.length - readable.length;
  if (unreadable > 0) {
    warnings.push(
      unreadable === 1
        ? "1 list file could not be read, so it was skipped."
        : `${unreadable} list files could not be read, so they were skipped.`,
    );
  }
  if (readable.length > lists.length) {
    const extra = readable.length - lists.length;
    warnings.push(
      `Up to ${LISTS_MAX} lists can be brought over, so ${extra === 1 ? "1 list was" : `${extra} lists were`} left out.`,
    );
  }
  return { ...parsed, wanted, lists, warnings };
}

/**
 * Every film in the export that needs finding, each once. The logged films come first
 * and in their own order, so the film at a place in `films` is at the same place here.
 */
export function filmsToMatch(whole: Pick<WholeExport, "films" | "wanted" | "lists">): NamedFilm[] {
  const all = new Map<string, NamedFilm>();
  const add = (film: NamedFilm) => {
    if (!all.has(filmKey(film))) all.set(filmKey(film), { title: film.title, year: film.year });
  };
  whole.films.forEach(add);
  whole.wanted.forEach(add);
  whole.lists.forEach((list) => list.films.forEach(add));
  return [...all.values()];
}

/** One file a person chose or dropped. A browser File fits `file`. */
export type PickedFile = {
  /**
   * Where the file sits, counting from the top of what was chosen: "ratings.csv" for a
   * file chosen on its own, "lists/rewatch.csv" for a file inside a dropped folder.
   */
  path: string;
  file: { size: number; arrayBuffer: () => Promise<ArrayBuffer> };
};

/**
 * Reads whatever a person chose or dropped. A zip is read as the export. Anything else
 * is taken as the export already unzipped: the files with the expected names are read
 * and the rest are left alone. Throws an ImportError, safe to show, when it cannot be used.
 */
export async function readPickedFiles(picked: PickedFile[]): Promise<WholeExport> {
  const zip = picked.find((one) => one.path.toLowerCase().endsWith(".zip"));
  if (zip) {
    const wrong = problemWithFile({ name: zip.path, size: zip.file.size });
    if (wrong) throw new ImportError(wrong);
    return readWholeExport(unzipExport(new Uint8Array(await zip.file.arrayBuffer())));
  }

  let lists = 0;
  const expected = picked.filter((one) => {
    const kind = expectedFile(one.path)?.kind;
    return kind !== undefined && (kind !== "list" || ++lists <= IMPORT_MAX_LIST_FILES);
  });
  if (expected.length === 0) throw new ImportError(NOT_AN_EXPORT);
  // Added up before any file is read into memory.
  if (expected.reduce((total, one) => total + one.file.size, 0) > IMPORT_MAX_UNZIPPED_BYTES) throw new ImportError(TOO_LARGE);

  const files = await Promise.all(
    expected.map(async (one) => ({ path: one.path, bytes: new Uint8Array(await one.file.arrayBuffer()) })),
  );
  return readWholeExport(toTexts(files));
}
