"use client";

import { useState, type ReactNode } from "react";
import { TabPanel, Tabs } from "@/components/tabs";
import { DISCUSSION_ENABLED } from "@/lib/config";
import type { ReviewTab } from "@/lib/reviews/wire";

// Discussion is version two. Its tab only exists while the flag in lib/config.ts is on.
const discussionOn: boolean = DISCUSSION_ENABLED;

type FilmSectionsProps = {
  reviews: ReactNode;
  /** What sits in Thoughts (#44), with how many of each there are. Missing when the film has none: no empty tab is drawn. */
  thoughts?: { list: ReactNode; counts: Record<ReviewTab, number> };
  /** The tab the address asked for. */
  tab: ReviewTab;
};

/**
 * The lower part of a film page. A film with nothing in Thoughts, with Discussion off, has one section called
 * Reviews. Otherwise the parts are tabs: Reviews, Thoughts when the film has any, and Discussion when it is on.
 *
 * Reviews and Thoughts both stay on the page, one of them hidden, so pages a reader loaded with "Show more" are
 * still there when they come back. The tab is kept in the address as `?tab=thoughts`, so a link can point at it.
 */
export function FilmSections({ reviews, thoughts, tab: asked }: FilmSectionsProps) {
  const [tab, setTab] = useState<string>(thoughts ? asked : "reviews");

  if (!thoughts && !discussionOn) {
    return (
      <section id="reviews" className="mt-10 scroll-mt-6">
        <h2 className="border-b border-line pb-2.5 text-xl leading-tight font-semibold">Reviews</h2>
        {reviews}
      </section>
    );
  }

  const tabs = [
    { id: "reviews", label: "Reviews", count: thoughts?.counts.reviews },
    ...(thoughts ? [{ id: "thoughts", label: "Thoughts", count: thoughts.counts.thoughts }] : []),
    ...(discussionOn ? [{ id: "discussion", label: "Discussion" }] : []),
  ];

  function select(next: string) {
    setTab(next);
    // Next.js follows the address when it is changed this way, and nothing is asked of the server.
    window.history.replaceState(null, "", next === "thoughts" ? "?tab=thoughts" : window.location.pathname);
  }

  return (
    <section id="reviews" className="mt-10 scroll-mt-6">
      <Tabs id="film" label="Film sections" tabs={tabs} selected={tab} onSelect={select} />
      <TabPanel tabsId="film" tabId="reviews" hidden={tab !== "reviews"}>
        {reviews}
      </TabPanel>
      {thoughts && (
        <TabPanel tabsId="film" tabId="thoughts" hidden={tab !== "thoughts"}>
          {thoughts.list}
        </TabPanel>
      )}
      {discussionOn && (
        <TabPanel tabsId="film" tabId="discussion" hidden={tab !== "discussion"}>
          <p className="py-[22px] text-soft">No discussion yet</p>
        </TabPanel>
      )}
    </section>
  );
}
