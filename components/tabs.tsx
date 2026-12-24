"use client";

import type { KeyboardEvent, ReactNode } from "react";
import { nextTabIndex } from "@/lib/tabs";

type Tab = {
  id: string;
  label: string;
  /** How many things the tab holds, drawn beside its label in gray. Left out when it is not known. */
  count?: number;
};

type TabsProps = {
  /** A name unique on the page. It links each tab to its panel. */
  id: string;
  /** What this group of tabs is for, read out by screen readers. */
  label: string;
  tabs: Tab[];
  /** The id of the tab that is showing. */
  selected: string;
  onSelect: (tabId: string) => void;
};

/**
 * A row of tabs. Put the content of the selected tab in a <TabPanel> below it:
 *
 * <Tabs id="film" label="Film sections" tabs={tabs} selected={tab} onSelect={setTab} />
 * <TabPanel tabsId="film" tabId={tab}>...</TabPanel>
 */
export function Tabs({ id, label, tabs, selected, onSelect }: TabsProps) {
  // Arrow keys move between tabs, the way screen reader users expect.
  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = nextTabIndex(index, event.key, tabs.length);
    if (next === index) return;
    event.preventDefault();
    onSelect(tabs[next].id);
    const buttons = event.currentTarget.parentElement?.children;
    (buttons?.[next] as HTMLElement | undefined)?.focus();
  }

  return (
    <div role="tablist" aria-label={label} className="flex gap-[26px] border-b border-line">
      {tabs.map((tab, index) => {
        const isSelected = tab.id === selected;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`${id}-tab-${tab.id}`}
            aria-controls={`${id}-panel-${tab.id}`}
            aria-selected={isSelected}
            // Only the selected tab is a Tab stop. The arrow keys reach the others.
            tabIndex={isSelected ? 0 : -1}
            onClick={() => onSelect(tab.id)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={`-mb-px min-h-11 cursor-pointer border-b-2 font-semibold ${
              isSelected ? "border-ink text-ink" : "border-transparent text-soft"
            }`}
          >
            {tab.label}
            {/* The space is part of the tab's name, which is read out as "Thoughts 3". */}
            {tab.count !== undefined && <span className="text-sm font-normal text-soft tabular-nums"> {tab.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

type TabPanelProps = {
  /** The `id` given to the <Tabs> this panel belongs to. */
  tabsId: string;
  /** The id of the tab whose content this is. */
  tabId: string;
  /** True for a panel that stays on the page while another tab is showing, so what it has loaded is kept. */
  hidden?: boolean;
  children: ReactNode;
};

export function TabPanel({ tabsId, tabId, hidden, children }: TabPanelProps) {
  return (
    <div role="tabpanel" id={`${tabsId}-panel-${tabId}`} aria-labelledby={`${tabsId}-tab-${tabId}`} hidden={hidden}>
      {children}
    </div>
  );
}
