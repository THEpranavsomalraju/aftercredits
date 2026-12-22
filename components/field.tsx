import { CaretDownIcon } from "@phosphor-icons/react/ssr";
import type { ComponentProps } from "react";

// One look for every form field, so inputs, textareas, and selects line up.
const fieldClass =
  "min-h-11 w-full rounded-button border border-line bg-raised px-3 py-2.5 text-base text-ink " +
  "transition-colors duration-150 ease-out placeholder:text-soft hover:border-soft/60 disabled:pointer-events-none disabled:opacity-40";

// Every field needs a label: wrap it in <label>, or pass aria-label.

export function TextInput({ type = "text", className = "", ...props }: ComponentProps<"input">) {
  return <input type={type} className={`${fieldClass} ${className}`} {...props} />;
}

export function Textarea({ className = "", ...props }: ComponentProps<"textarea">) {
  return <textarea className={`${fieldClass} min-h-48 resize-y ${className}`} {...props} />;
}

/**
 * The className goes on the wrapper, so it can size the select in a row of fields.
 * A choice too long for a narrow select ends in "…" instead of being cut mid-letter.
 */
export function Select({ className = "", ...props }: ComponentProps<"select">) {
  return (
    <span className={`relative block ${className}`}>
      <select className={`${fieldClass} appearance-none truncate pr-9`} {...props} />
      <CaretDownIcon aria-hidden="true" className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-soft" />
    </span>
  );
}
