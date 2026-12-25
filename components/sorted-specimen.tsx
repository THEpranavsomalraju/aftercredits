"use client";

import { useState } from "react";
import { Tabs } from "@/components/tabs";

type Sits = "reviews" | "thoughts";

const TABS: { id: Sits; label: string }[] = [
  { id: "reviews", label: "Reviews" },
  { id: "thoughts", label: "Thoughts" },
];

// Two texts written for this page about one film, to show what the check does with each. They are nobody's:
// no name, no stars, no date. The film is one of FIRST_VISIT_FILMS in lib/config.ts (655), so it is a real one.
const FILM = { title: "Paris, Texas", year: 1984 };
const EXAMPLES: Record<Sits, { text: string; sits: string; why?: string }> = {
  // Three yeses: it is about the film, says what the writer thought, and points to a scene in it.
  reviews: {
    text: "Travis turns his chair away from the glass before he can tell her any of it. He spent the first half hour of the film without a word, and now he can’t stop, into a telephone, to someone who can’t see him. I believed all of it, and I’m not sure I could sit through it twice.",
    sits: "In Reviews",
  },
  // The words components/my-review-check.tsx gives a writer whose text points to nothing in the film.
  thoughts: { text: "Cinema is back.", sits: "In Thoughts", why: "It doesn’t point to anything in the film." },
};

/**
 * The Reviews and Thoughts tabs of a film page, on the home page a visitor who is not signed in gets (#339), with
 * one example in each. The tabs are the film page's own (components/tabs.tsx).
 *
 * Both panels are drawn in the same place and the one not chosen is only made invisible, so the part is as tall
 * as the taller of the two and the page does not move. Reviews is chosen first, which is also what shows before
 * the script has loaded.
 */
export function SortedSpecimen() {
  const [selected, setSelected] = useState<Sits>("reviews");

  return (
    <div className="max-w-[460px]">
      <p className="text-sm text-soft">An example</p>
      <p className="mt-1 mb-2 text-sm">
        <span className="font-read text-[17px] italic">{FILM.title}</span> <span className="text-soft tabular-nums">{FILM.year}</span>
      </p>
      <Tabs id="sorted" label="An example review and an example thought" tabs={TABS} selected={selected} onSelect={(id) => setSelected(id as Sits)} />
      <div className="grid">
        {TABS.map(({ id }) => {
          const example = EXAMPLES[id];
          return (
            <div
              key={id}
              role="tabpanel"
              id={`sorted-panel-${id}`}
              aria-labelledby={`sorted-tab-${id}`}
              // Invisible is also out of reach of the keyboard and of screen readers.
              className={`col-start-1 row-start-1 pt-5 ${id === selected ? "" : "invisible"}`}
            >
              <p className="font-read text-[17px] leading-[1.6] text-pretty">{example.text}</p>
              <p className="mt-4 text-[15px] font-semibold">{example.sits}</p>
              {example.why && <p className="mt-1 text-soft">{example.why}</p>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
