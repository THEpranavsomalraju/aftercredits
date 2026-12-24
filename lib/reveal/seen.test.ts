import { beforeEach, describe, expect, it, vi } from "vitest";
import { hasSeenReveal, markRevealSeen, revealSeenKey } from "./seen";

// The tests run outside a browser, so this stands in for its storage.
const kept = new Map<string, string>();
const storage = {
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => void kept.set(key, value),
  clear: () => kept.clear(),
};

beforeEach(() => {
  kept.clear();
  storage.setItem = (key, value) => void kept.set(key, value);
  vi.stubGlobal("localStorage", storage);
});

describe("whether the reveal has been seen", () => {
  it("is not seen until it is marked, and is kept in this browser under the person's id", () => {
    expect(hasSeenReveal("person-a")).toBe(false);
    markRevealSeen("person-a");
    expect(hasSeenReveal("person-a")).toBe(true);
    expect(localStorage.getItem(revealSeenKey("person-a"))).toBe("true");
    expect(revealSeenKey("person-a")).toContain("person-a");
  });

  it("is each person's own, so two people who share a browser both get their first time", () => {
    markRevealSeen("person-b");
    expect(hasSeenReveal("person-b")).toBe(true);
    expect(hasSeenReveal("person-c")).toBe(false);
  });

  it("is forgotten when the browser's storage is cleared", () => {
    markRevealSeen("person-d");
    localStorage.clear();
    expect(hasSeenReveal("person-d")).toBe(false);
  });

  it("takes anything else kept there as not seen", () => {
    localStorage.setItem(revealSeenKey("person-e"), "{not json");
    expect(hasSeenReveal("person-e")).toBe(false);
    localStorage.setItem(revealSeenKey("person-e"), "1");
    expect(hasSeenReveal("person-e")).toBe(false);
  });

  it("still remembers until the page closes when storage refuses to keep anything", () => {
    storage.setItem = () => {
      throw new Error("full");
    };
    expect(hasSeenReveal("person-f")).toBe(false);
    markRevealSeen("person-f");
    expect(hasSeenReveal("person-f")).toBe(true);
  });
});
