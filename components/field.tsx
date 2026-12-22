import type { ComponentProps } from "react";

// One look for every form field, so inputs, textareas, and selects line up.
const fieldClass =
  "min-h-11 w-full rounded-button border border-line bg-raised px-3 py-2.5 text-base text-ink " +
  "placeholder:text-soft disabled:opacity-40";

// Every field needs a label: wrap it in <label>, or pass aria-label.

export function TextInput({ type = "text", className = "", ...props }: ComponentProps<"input">) {
  return <input type={type} className={`${fieldClass} ${className}`} {...props} />;
}

export function Textarea({ className = "", ...props }: ComponentProps<"textarea">) {
  return <textarea className={`${fieldClass} min-h-48 resize-y ${className}`} {...props} />;
}

export function Select({ className = "", ...props }: ComponentProps<"select">) {
  return <select className={`${fieldClass} ${className}`} {...props} />;
}
