"use client";

import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/button";
import { HISTORY_PICTURE_FILE_NAME } from "@/lib/config";
import { historyPicture, type HistoryPicture, type PictureColor, type PictureText } from "@/lib/import/picture";
import type { ImportStats } from "@/lib/import/stats";

type HistoryPictureButtonsProps = {
  stats: ImportStats;
  wanted: number;
  lists: number;
};

/**
 * "Save as a picture" and, where the browser can share a file, "Share". The picture is drawn on a canvas
 * in the browser from the figures on the screen, so nothing is sent anywhere.
 */
export function HistoryPictureButtons({ stats, wanted, lists }: HistoryPictureButtonsProps) {
  const [outcome, setOutcome] = useState<"saved" | "failed" | null>(null);
  // Only the browser knows whether it can share a file, so the server and the first paint leave "Share" out.
  const shares = useSyncExternalStore(noChanges, canShareFiles, () => false);

  async function save() {
    try {
      const file = await drawFile(historyPicture({ stats, wanted, lists }));
      // A link pressed by the page is how a browser is asked to save a file it was not sent.
      const address = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = address;
      link.download = HISTORY_PICTURE_FILE_NAME;
      document.body.append(link);
      link.click();
      link.remove();
      // The browser has the file by the time the press returns. Letting go a little later is the safe side.
      setTimeout(() => URL.revokeObjectURL(address), 1000);
      setOutcome("saved");
    } catch {
      setOutcome("failed");
    }
  }

  async function share() {
    try {
      const file = await drawFile(historyPicture({ stats, wanted, lists }));
      await navigator.share({ files: [file] });
      setOutcome(null);
    } catch (error) {
      // Closing the share sheet without choosing anything is not a failure.
      const cancelled = error instanceof DOMException && error.name === "AbortError";
      setOutcome(cancelled ? null : "failed");
    }
  }

  return (
    <div className="mt-6">
      <div className="flex flex-wrap gap-3">
        <Button variant="quiet" onClick={save}>
          Save as a picture
        </Button>
        {shares && (
          <Button variant="quiet" onClick={share}>
            Share
          </Button>
        )}
      </div>
      {outcome === "saved" && (
        <p role="status" className="mt-3 text-sm text-soft">
          Your picture is saved. Look for {HISTORY_PICTURE_FILE_NAME}.
        </p>
      )}
      {outcome === "failed" && (
        <p role="alert" className="mt-3 text-sm text-soft">
          That did not work. Try again.
        </p>
      )}
    </div>
  );
}

/** Whether a browser can share never changes while the page is open, so there is nothing to listen for. */
function noChanges() {
  return () => {};
}

function canShareFiles(): boolean {
  if (typeof navigator.share !== "function" || typeof navigator.canShare !== "function") return false;
  return navigator.canShare({ files: [new File([], HISTORY_PICTURE_FILE_NAME, { type: "image/png" })] });
}

// The star from app/globals.css, drawn in a box 24 wide and tall.
const STAR_BOX = 24;
const STAR_SHAPE = "M12.00 1.10L14.88 8.64L22.94 9.05L16.66 14.11L18.76 21.90L12.00 17.50L5.24 21.90L7.34 14.11L1.06 9.05L9.12 8.64Z";

/** Draws the picture on a canvas and gives it back as a PNG file. */
async function drawFile(picture: HistoryPicture): Promise<File> {
  // The colors and the font are read from the page as it is now, so the picture follows the tokens.
  const page = getComputedStyle(document.body);
  const color = (token: PictureColor) => page.getPropertyValue(`--${token}`).trim();
  const font = (text: Pick<PictureText, "weight" | "size">) => `${text.weight} ${text.size}px ${page.fontFamily}`;

  // The site's font may not have been needed in every weight yet. Wait for the ones the picture uses.
  const texts = picture.parts.filter((part) => part.kind === "text");
  await Promise.all(texts.map((text) => document.fonts.load(font(text), text.text)));

  const canvas = document.createElement("canvas");
  canvas.width = picture.width;
  canvas.height = picture.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot draw the picture.");

  context.fillStyle = color("bg");
  context.fillRect(0, 0, picture.width, picture.height);

  for (const part of picture.parts) {
    context.fillStyle = color(part.color);
    if (part.kind === "box") {
      context.beginPath();
      context.roundRect(part.x, part.y, part.width, part.height, part.radius);
      context.fill();
    } else if (part.kind === "star") {
      context.save();
      context.translate(part.x, part.y);
      context.scale(part.size / STAR_BOX, part.size / STAR_BOX);
      context.fill(new Path2D(STAR_SHAPE));
      context.restore();
    } else {
      // Text that is too wide is drawn smaller, never squeezed or cut off.
      context.font = font(part);
      const width = context.measureText(part.text).width;
      if (width > part.maxWidth) context.font = font({ weight: part.weight, size: Math.floor((part.size * part.maxWidth) / width) });
      context.textAlign = part.align;
      context.textBaseline = "alphabetic";
      context.fillText(part.text, part.x, part.y);
    }
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("This browser could not make the picture.");
  return new File([blob], HISTORY_PICTURE_FILE_NAME, { type: "image/png" });
}
