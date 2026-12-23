"use client";

import { useState } from "react";
import { Button } from "@/components/button";
import { buildExportFiles, exportZipName, toExportLogs } from "@/lib/export/build";
import { saveFile } from "@/lib/export/save-file";
import { zipFiles } from "@/lib/export/zip";
import { listsStore } from "@/lib/lists/store";
import type { LogSurroundings } from "@/lib/logs/source";
import { logStore } from "@/lib/logs/store";
import { toCatalogue } from "@/lib/logs/view";
import { savedStore } from "@/lib/saved/store";

/**
 * The "Download everything" button on the profile. It builds the zip in the
 * browser and hands it over as a download, so nothing is sent anywhere.
 * The person's logs, "Want to watch" and the lists are read from the stores at the moment of the press. When the
 * logs, "Want to watch" or the lists could not be read, nothing is downloaded and the line below the button says so. On a laptop or a preview link, a person with
 * no log of their own gets the stand-in log, the same one the profile shows them.
 */
export function DownloadData({ around }: { around: LogSurroundings }) {
  const [outcome, setOutcome] = useState<"started" | "failed" | null>(null);
  // Kept from the press, so the line below still names the right file after midnight.
  const [fileName, setFileName] = useState("");

  async function download() {
    try {
      // The logs may not have been read yet when the button is pressed early.
      await logStore.ready();
      // Another person may have signed in on this browser from another tab. The logs on this page are then not
      // theirs to take away: nothing is written, and the store reads the log of whoever is signed in now.
      if (!(await logStore.stillTheirs())) return setOutcome("failed");
      // The same for Want to watch. A list that could not be read is never downloaded as an empty one.
      if (savedStore.status() === "failed") savedStore.retry();
      await savedStore.ready();
      // And for the lists. A download without them would look complete and not be.
      if (listsStore.status() === "failed") listsStore.retry();
      await listsStore.ready();
      // All three were read for one person. Any other mix is not one person's data.
      if (!(await logStore.stillTheirs())) return setOutcome("failed");
      const own = logStore.read();
      const now = new Date();
      const name = exportZipName(now);
      const files = buildExportFiles({
        logs: toExportLogs(own.length > 0 ? own : around.standIn, toCatalogue(around.films, around.everyFilmHasPage)),
        wantToWatch: savedStore.read(),
        lists: listsStore.read(),
        exportedAt: now.toISOString(),
        logsKeptIn: logStore.keptIn() ?? "browser",
        wantToWatchKeptIn: savedStore.keptIn() ?? "browser",
        listsKeptIn: listsStore.keptIn() ?? "browser",
      });
      const zip = new Blob([zipFiles(files, now) as BlobPart], { type: "application/zip" });

      saveFile(name, zip);

      setFileName(name);
      setOutcome("started");
    } catch {
      setOutcome("failed");
    }
  }

  return (
    <>
      <Button variant="quiet" onClick={() => void download()} className="mt-4">
        Download everything
      </Button>
      {outcome === "started" && (
        <p role="status" className="mt-3 text-sm text-soft">
          Download started. Look for {fileName}.
        </p>
      )}
      {outcome === "failed" && (
        <p role="alert" className="mt-3 text-sm text-soft">
          The download didn’t start. Try again.
        </p>
      )}
    </>
  );
}
