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

const switchClass =
  "relative h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full bg-line transition-colors duration-150 ease-out " +
  "before:absolute before:top-0.5 before:left-0.5 before:size-5 before:rounded-full before:bg-soft " +
  "before:transition-[translate,background-color] before:duration-150 before:ease-out " +
  "checked:bg-ink checked:before:translate-x-5 checked:before:bg-bg disabled:cursor-default disabled:opacity-40";

/** An on and off switch. Put it in a <label> with its words, so the whole row can be pressed. */
export function Switch({ className = "", ...props }: Omit<ComponentProps<"input">, "type" | "role">) {
  return <input type="checkbox" role="switch" className={`${switchClass} ${className}`} {...props} />;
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
