import { afterEach, describe, expect, it, vi } from "vitest";
import { readDraft, writeDraft, type LogDraft } from "./draft";

const film = { id: "orbit", title: "Orbit", year: 2021, director: "A. Person", accent: "#888888" };

/** Stands in for the browser's storage, holding what a draft was saved as. */
function storeHolding(saved: unknown) {
  const items = new Map<string, string>([["log-draft", JSON.stringify(saved)]]);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("readDraft", () => {
  it("loads a draft saved before the details and the two choices existed", () => {
    storeHolding({ film, rating: 4, text: "Good." });
    expect(readDraft()).toEqual({
      film,
      rating: 4,
      text: "Good.",
      howWatched: null,
      cut: null,
      didNotFinish: false,
      onlyMe: false,
    });
  });

  it("brings back both choices and a missing rating", () => {
    const draft: LogDraft = { film, rating: null, text: "", howWatched: "home", cut: null, didNotFinish: true, onlyMe: true };
    storeHolding(null);
    writeDraft(draft);
    expect(readDraft()).toEqual(draft);
  });

  it("drops a draft whose choices are not true or false", () => {
    storeHolding({ film, rating: 4, text: "", didNotFinish: "yes" });
    expect(readDraft()).toBeNull();
  });
});
