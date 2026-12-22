"use client";

import { useId } from "react";

type CheckRowProps = {
  label: string;
  /** One short line that says what ticking it does. */
  explanation: string;
  checked: boolean;
  onChange: (next: boolean) => void;
};

/**
 * A yes-or-no choice as one row: a checkbox, its label, and a line of explanation.
 * The tick takes the accent color of whatever it sits in.
 */
export function CheckRow({ label, explanation, checked, onChange }: CheckRowProps) {
  const labelId = useId();
  const explanationId = useId();

  return (
    // The whole row is the label, so a tap anywhere on it ticks the box. Full touch height on phones.
    <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1.5">
      <input
        type="checkbox"
        checked={checked}
        // Named by the label alone, so the explanation is read once, as a description.
        aria-labelledby={labelId}
        aria-describedby={explanationId}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 size-5 shrink-0 cursor-pointer accent-accent"
      />
      <span className="text-sm">
        <span id={labelId} className="block">
          {label}
        </span>
        <span id={explanationId} className="block text-soft">
          {explanation}
        </span>
      </span>
    </label>
  );
}
