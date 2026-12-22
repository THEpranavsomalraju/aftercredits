"use client";

import { useState } from "react";
import { Button } from "@/components/button";
import { EXPORT_ZIP_NAME } from "@/lib/config";
import { buildExportFiles, type ExportLog } from "@/lib/export/build";
import { zipFiles } from "@/lib/export/zip";
import { listsStore } from "@/lib/lists/store";
import { savedStore } from "@/lib/saved/store";

/**
 * The "Download everything" button on the profile. It builds the zip in the
 * browser and hands it over as a download, so nothing is sent anywhere.
 * The logs come from the server (lib/export/source.ts). "Want to watch" and
 * the lists are read from this browser's stores at the moment of the press.
 */
export function DownloadData({ logs }: { logs: ExportLog[] }) {
  const [outcome, setOutcome] = useState<"started" | "failed" | null>(null);

  function download() {
    try {
      const now = new Date();
      const files = buildExportFiles({
        logs,
        wantToWatch: savedStore.read(),
        lists: listsStore.read(),
        exportedAt: now.toISOString(),
      });
      const zip = new Blob([zipFiles(files, now) as BlobPart], { type: "application/zip" });

      // A link pressed by the page is how a browser is asked to save a file it was not sent.
      const address = URL.createObjectURL(zip);
      const link = document.createElement("a");
      link.href = address;
      link.download = EXPORT_ZIP_NAME;
      document.body.append(link);
      link.click();
      link.remove();
      // The browser has the file by the time the press returns. Letting go a little later is the safe side.
      setTimeout(() => URL.revokeObjectURL(address), 1000);

      setOutcome("started");
    } catch {
      setOutcome("failed");
    }
  }

  return (
    <>
      <Button variant="quiet" onClick={download} className="mt-4">
        Download everything
      </Button>
      {outcome === "started" && (
        <p role="status" className="mt-3 text-sm text-soft">
          Your download has started. Look for {EXPORT_ZIP_NAME}.
        </p>
      )}
      {outcome === "failed" && (
        <p role="alert" className="mt-3 text-sm text-soft">
          That did not work. Try again.
        </p>
      )}
    </>
  );
}
