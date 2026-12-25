"use client";

import { useId } from "react";

type OrderChoiceProps<Id extends string> = {
  /** The orders on offer. The id is kept in the page, and the label is what people read. */
  choices: readonly { id: Id; label: string }[];
  chosen: Id;
  onChoose: (id: Id) => void;
};

/**
 * The order of a list of films: the words "Order by", then the orders in a box of their own with the
 * chosen one filled in. The label stands outside the box and is not a button, so it is never read as
 * one more order. The log and Want to watch both use it.
 */
export function OrderChoice<Id extends string>({ choices, chosen, onChoose }: OrderChoiceProps<Id>) {
  const labelId = useId();
  return (
    <div role="group" aria-labelledby={labelId} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span id={labelId} className="text-soft">
        Order by
      </span>
      <div className="flex rounded-button border border-line p-0.5">
        {choices.map((choice) => (
          <button
            key={choice.id}
            type="button"
            aria-pressed={choice.id === chosen}
            onClick={() => onChoose(choice.id)}
            className={`min-h-11 cursor-pointer rounded-[4px] px-3 transition-colors duration-150 ease-out sm:min-h-8 ${
              choice.id === chosen ? "bg-line font-semibold text-ink" : "text-soft hover:text-ink"
            }`}
          >
            {choice.label}
          </button>
        ))}
      </div>
    </div>
  );
}
