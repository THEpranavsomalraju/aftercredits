"use client";

type ChoiceChipsProps<Id extends string> = {
  /** What is being chosen, shown above the chips. */
  label: string;
  options: readonly { id: Id; label: string }[];
  /** The chosen id, or null when nothing is chosen. */
  value: Id | null;
  onChange: (next: Id | null) => void;
};

/**
 * A short row of choices where at most one is chosen, and none is fine.
 * One tap chooses. Tapping the chosen one again clears it.
 * The chosen chip takes the accent color of whatever it sits in.
 */
export function ChoiceChips<Id extends string>({ label, options, value, onChange }: ChoiceChipsProps<Id>) {
  return (
    <fieldset>
      <legend className="text-sm text-soft">{label}</legend>
      <div className="mt-1.5 flex flex-wrap gap-2">
        {options.map((option) => {
          const chosen = option.id === value;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={chosen}
              onClick={() => onChange(chosen ? null : option.id)}
              // Full touch height on phones, a little shorter where there is a mouse.
              className={`inline-flex min-h-11 cursor-pointer items-center rounded-button px-3 text-sm transition-colors duration-150 ease-out sm:min-h-9 ${
                chosen
                  ? "bg-accent/15 text-accent inset-ring inset-ring-accent"
                  : "text-soft inset-ring inset-ring-line hover:text-ink"
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
