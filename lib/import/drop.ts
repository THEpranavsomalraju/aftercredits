import { EXPORT_JSON_NAME, IMPORT_MAX_LIST_FILES } from "@/lib/config";
import { expectedFile, type PickedFile } from "./files";

// Taking files out of a drop, in the browser. A drop can carry the zip, loose files,
// or a folder: some browsers unzip a download on their own, and what the person then
// has is a folder. Names are only compared with the names an export has (see expectedFile).

/** True when what is being dragged over the page is files, and not text or a link. */
export function carriesFiles(data: DataTransfer | null): boolean {
  return data !== null && Array.from(data.types).includes("Files");
}

/** Every entry in a folder. The browser hands them over a batch at a time, until a batch is empty. */
async function entriesIn(folder: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = folder.createReader();
  const all: FileSystemEntry[] = [];
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (batch.length === 0) return all;
    all.push(...batch);
  }
}

const fileOf = (entry: FileSystemEntry) =>
  new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));

/**
 * The export's files in a dropped folder: the expected names at its top, and the CSV
 * files in its lists folder. Nothing else in the folder is opened.
 */
async function filesInFolder(folder: FileSystemDirectoryEntry): Promise<PickedFile[]> {
  const picked: PickedFile[] = [];
  for (const entry of await entriesIn(folder)) {
    // Our own download, unzipped, is a folder too. Its JSON file is the one that is read.
    if (entry.isFile && (expectedFile(entry.name) || entry.name === EXPORT_JSON_NAME)) picked.push({ path: entry.name, file: await fileOf(entry) });
    if (entry.isDirectory && entry.name.toLowerCase() === "lists") {
      const lists = (await entriesIn(entry as FileSystemDirectoryEntry))
        .filter((inside) => inside.isFile && expectedFile(`lists/${inside.name}`))
        .slice(0, IMPORT_MAX_LIST_FILES);
      for (const inside of lists) picked.push({ path: `lists/${inside.name}`, file: await fileOf(inside) });
    }
  }
  return picked;
}

/**
 * The files in a drop. Call it inside the drop event: the browser only lets the drop
 * be looked at while the event is being handled, so everything is taken out of it
 * before the first wait.
 */
export function droppedFiles(data: DataTransfer): Promise<PickedFile[]> {
  const dropped = Array.from(data.items)
    .filter((item) => item.kind === "file")
    .map((item) => ({ entry: item.webkitGetAsEntry?.() ?? null, file: item.getAsFile() }));
  const loose = Array.from(data.files);

  return (async () => {
    if (dropped.length === 0) return loose.map((file) => ({ path: file.name, file }));
    const picked: PickedFile[] = [];
    for (const { entry, file } of dropped) {
      if (entry?.isDirectory) picked.push(...(await filesInFolder(entry as FileSystemDirectoryEntry)));
      else if (file) picked.push({ path: file.name, file });
    }
    return picked;
  })();
}
