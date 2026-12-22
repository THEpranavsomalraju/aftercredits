"use client";

import { useEffect } from "react";

/**
 * Washes the whole page lightly in one color, and makes it the accent color.
 * Film pages use the film's color. The page goes back to normal when this leaves.
 */
export function PageTint({ color }: { color: string }) {
  useEffect(() => {
    document.body.style.setProperty("--accent", color);
    document.body.classList.add("tint");
  }, [color]);

  useEffect(() => {
    return () => {
      document.body.style.removeProperty("--accent");
      document.body.classList.remove("tint");
    };
  }, []);

  return null;
}
