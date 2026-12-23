"use client";

import { useId, useState } from "react";
import type { CutBiography } from "@/lib/films/person-facts";

/**
 * The start of a person's biography, with a "More" button that shows the rest in place when there is more.
 * It is drawn as text, never as HTML. Nothing moves or fades when it opens.
 */
export function Biography({ start, rest, midSentence }: CutBiography) {
  const [open, setOpen] = useState(false);
  const textId = useId();

  return (
    <>
      <p id={textId} className="text-[15px] leading-relaxed text-pretty whitespace-pre-line [overflow-wrap:anywhere]">
        {start}
        {open ? rest : midSentence && "…"}
      </p>
      {rest !== "" && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={textId}
          onClick={() => setOpen(!open)}
          className="tap-room mt-1 cursor-pointer rounded-xs text-sm text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink motion-reduce:transition-none"
        >
          {open ? "Less" : "More"}
        </button>
      )}
    </>
  );
}
