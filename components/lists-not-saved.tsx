"use client";

import { useLists } from "@/lib/lists/use-lists";

/**
 * Why the last change to a list was taken back, where the account keeps the lists: the server refused it or did
 * not answer, and the lists on screen are again what the account holds. Nothing is drawn when every change was kept.
 */
export function ListsNotSaved({ className = "" }: { className?: string }) {
  const { notSaved } = useLists();
  if (!notSaved) return null;
  return (
    <p role="alert" className={`max-w-[52ch] text-sm ${className}`}>
      {notSaved}
    </p>
  );
}
