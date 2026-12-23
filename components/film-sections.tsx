"use client";

import { useState, type ReactNode } from "react";
import { TabPanel, Tabs } from "@/components/tabs";
import { DISCUSSION_ENABLED } from "@/lib/config";

// Discussion is version two. Its tab only exists while the flag in lib/config.ts is on.
const discussionOn: boolean = DISCUSSION_ENABLED;

const tabs = [
  { id: "reviews", label: "Reviews" },
  { id: "discussion", label: "Discussion" },
];

/**
 * The lower part of a film page. With Discussion off it is one section called
 * Reviews. With Discussion on, Reviews and Discussion become two tabs.
 */
export function FilmSections({ reviews }: { reviews: ReactNode }) {
  const [tab, setTab] = useState("reviews");

  if (!discussionOn) {
    return (
      <section className="mt-10">
        <h2 className="border-b border-line pb-2.5 text-xl leading-tight font-semibold">Reviews</h2>
        {reviews}
      </section>
    );
  }

  return (
    <section className="mt-10">
      <Tabs id="film" label="Film sections" tabs={tabs} selected={tab} onSelect={setTab} />
      <TabPanel tabsId="film" tabId={tab}>
        {tab === "reviews" ? reviews : <p className="py-[22px] text-soft">No discussion yet</p>}
      </TabPanel>
    </section>
  );
}
