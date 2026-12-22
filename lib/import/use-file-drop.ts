"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { carriesFiles, droppedFiles } from "./drop";
import type { PickedFile } from "./files";

/**
 * Lets files be dropped anywhere on the page, for as long as the screen that calls it is up.
 * `onDrop` gets what was dropped. Gives back true while files are being dragged over the page.
 */
export function useFileDrop(onDrop: (files: Promise<PickedFile[]>) => void): boolean {
  // True while files are being dragged over the page.
  const [dragging, setDragging] = useState(false);
  // How many elements the dragged files are over right now.
  const over = useRef(0);
  // A drop anywhere on the page counts, so the whole window listens while this screen is up.
  const onDrag = useEffectEvent((event: DragEvent) => {
    if (!carriesFiles(event.dataTransfer)) return;
    // Without this the browser would open the dropped file in place of the page.
    event.preventDefault();
    // Moving from one element to the next enters the new one before it leaves the old one,
    // so the count only falls to nothing when the files leave the window.
    if (event.type === "dragenter") over.current++;
    if (event.type === "dragleave") over.current--;
    if (event.type === "drop") over.current = 0;
    setDragging(over.current > 0);
    if (event.type === "drop" && event.dataTransfer) onDrop(droppedFiles(event.dataTransfer));
  });
  useEffect(() => {
    const listener = (event: DragEvent) => onDrag(event);
    const kinds = ["dragenter", "dragover", "dragleave", "drop"] as const;
    for (const kind of kinds) window.addEventListener(kind, listener);
    return () => {
      for (const kind of kinds) window.removeEventListener(kind, listener);
    };
  }, []);

  return dragging;
}
