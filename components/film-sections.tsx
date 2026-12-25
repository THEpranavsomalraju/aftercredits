"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { TabPanel, Tabs } from "@/components/tabs";
import { DISCUSSION_ENABLED } from "@/lib/config";
import { REVIEWS_SECTION_ID, type ReviewTab } from "@/lib/reviews/wire";

// Discussion is version two. Its tab only exists while the flag in lib/config.ts is on.
const discussionOn: boolean = DISCUSSION_ENABLED;

type FilmSectionsProps = {
  reviews: ReactNode;
  /** What sits in Thoughts (#44), with how many of each there are. Missing when the film has none: no empty tab is drawn. */
  thoughts?: { list: ReactNode; counts: Record<ReviewTab, number> };
};

/** The tab an address names with `?tab=`. One this film does not have, or none at all, is Reviews. */
function tabNamed(named: string | null, hasThoughts: boolean): string {
  if (named === "thoughts" && hasThoughts) return named;
  if (named === "discussion" && discussionOn) return named;
  return "reviews";
}

// The section clears the top of the window by this much when an address that ends in `#reviews` opens it.
const sectionClass = "mt-10 scroll-mt-6";

/**
 * The lower part of a film page. A film with nothing in Thoughts, with Discussion off, has one section called
 * Reviews. Otherwise the parts are tabs: Reviews, Thoughts when the film has any, and Discussion when it is on.
 *
 * Reviews and Thoughts both stay on the page, one of them hidden, so pages a reader loaded with "Show more" are
 * still there when they come back.
 *
 * The tab is whatever the address says (`?tab=thoughts`), so a link can point at it, and a link pressed on this
 * very page changes it. An address that ends in `#reviews` (reviewsAddress in lib/reviews/wire.ts) opens the
 * page at this section: the browser and Next.js do the scrolling, and this puts the keyboard there too.
 */
export function FilmSections({ reviews, thoughts }: FilmSectionsProps) {
  const tabs = [
    { id: "reviews", label: "Reviews", count: thoughts?.counts.reviews },
    ...(thoughts ? [{ id: "thoughts", label: "Thoughts", count: thoughts.counts.thoughts }] : []),
    ...(discussionOn ? [{ id: "discussion", label: "Discussion" }] : []),
  ];
  const hasThoughts = thoughts !== undefined;
  const tab = tabNamed(useSearchParams().get("tab"), hasThoughts);

  const section = useRef<HTMLElement>(null);
  // What a link to this section had as `?tab=`, from when the link is followed until the keyboard has been put there.
  const arriving = useRef<{ tab: string | null } | null>(null);
  // Counts the times a link led here, so each one draws the page again even when the tab stays.
  const [presses, setPresses] = useState(0);

  // Remembers that a link led here: the address the page opened with, a `#reviews` typed at the end of the address,
  // and a link pressed on the page itself (the log window's "Read reviews").
  useEffect(() => {
    const leadsHere = (to: URL) => to.origin === window.location.origin && to.pathname === window.location.pathname && to.hash === `#${REVIEWS_SECTION_ID}`;
    const arrive = (to: URL) => {
      arriving.current = { tab: to.searchParams.get("tab") };
      setPresses((count) => count + 1);
    };
    const onAddress = () => {
      const address = new URL(window.location.href);
      if (leadsHere(address)) arrive(address);
    };
    function onClick(event: MouseEvent) {
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      // A press that opens the link somewhere else leaves this page as it is.
      if (!(link instanceof HTMLAnchorElement) || link.target || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const to = new URL(link.href);
      if (!leadsHere(to)) return;
      // The page is already here, so the link is followed on the spot: the tab changes in the address as it does
      // when a tab is pressed, and Next.js, which leaves a prevented press alone, asks the server for nothing.
      event.preventDefault();
      window.history.replaceState(null, "", to.pathname + to.search);
      arrive(to);
    }

    onAddress();
    window.addEventListener("hashchange", onAddress);
    // Heard on the way down, before the link's own handler, so Next.js sees that the press was dealt with.
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("hashchange", onAddress);
      document.removeEventListener("click", onClick, true);
    };
  }, []);

  // Once the tab the link named is the one showing, the page is brought to this section and the keyboard is put on
  // the tab, or on the heading of a film with no tabs. Next.js scrolls to a `#` only when the part is already drawn,
  // which it is not when the film's page comes after its loading screen, and it never moves the keyboard.
  useEffect(() => {
    if (!arriving.current || tabNamed(arriving.current.tab, hasThoughts) !== tab) return;

    function land() {
      arriving.current = null;
      const part = section.current;
      // Not animated. The section's `scroll-margin-top` keeps it clear of the top of the window.
      part?.scrollIntoView();
      const to = part?.querySelector<HTMLElement>("[role=tab][aria-selected=true]") ?? part?.querySelector<HTMLElement>("h2");
      to?.focus({ preventScroll: true });
      // The `#` has done its work. Without it, coming back to this page later returns to where the reader was.
      if (window.location.hash === `#${REVIEWS_SECTION_ID}`) window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }

    // A window that is closing (the log window, whose "Read reviews" leads here) hands the keyboard back to the
    // button that opened it. This waits for that, so the keyboard ends here.
    const open = document.querySelector("dialog[open]");
    if (!open) return land();
    open.addEventListener("close", land, { once: true });
    return () => open.removeEventListener("close", land);
  }, [tab, presses, hasThoughts]);

  if (!thoughts && !discussionOn) {
    return (
      <section ref={section} id={REVIEWS_SECTION_ID} className={sectionClass}>
        {/* It can hold the keyboard, for a link that leads here, and is not a stop of the Tab key. */}
        <h2 tabIndex={-1} className="border-b border-line pb-2.5 text-xl leading-tight font-semibold">
          Reviews
        </h2>
        {reviews}
      </section>
    );
  }

  function select(next: string) {
    // Next.js follows the address when it is changed this way, and nothing is asked of the server.
    window.history.replaceState(null, "", next === "reviews" ? window.location.pathname : `?tab=${next}`);
  }

  return (
    <section ref={section} id={REVIEWS_SECTION_ID} className={sectionClass}>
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
