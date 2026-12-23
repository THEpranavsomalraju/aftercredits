import { afterEach, describe, expect, it, vi } from "vitest";
import { LOG_DETAILS_LINE_MAX_CHARS, LOG_WHERE_MAX_CHARS } from "@/lib/config";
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
  it("loads a draft saved before the details and the choices existed", () => {
    storeHolding({ film, rating: 4, text: "Good." });
    expect(readDraft()).toEqual({
      film,
      rating: 4,
      text: "Good.",
      detailsLine: "",
      detailsFix: {},
      didNotFinish: false,
      onlyMe: false,
      spoilers: false,
    });
  });

  it("brings back every choice and a missing rating", () => {
    const draft: LogDraft = {
      film,
      rating: null,
      text: "",
      detailsLine: "Netflix at home with Maya, again",
      detailsFix: { rewatch: false, moved: [{ text: "Netflix", to: "where" }] },
      didNotFinish: true,
      onlyMe: true,
      spoilers: true,
    };
    storeHolding(null);
    writeDraft(draft);
    expect(readDraft()).toEqual(draft);
  });

  it("turns the details of a draft saved before the details line into the line a person would have written", () => {
    storeHolding({ film, rating: 4, text: "", howWatched: "35mm", cut: "directors", versionNote: "Live score", where: "the Prism", watchedWith: "Maya" });
    expect(readDraft()).toMatchObject({ detailsLine: "on 35mm, director’s cut, Live score, at the Prism, with Maya", detailsFix: {} });
    expect(readDraft()).not.toHaveProperty("howWatched");
    expect(readDraft()).not.toHaveProperty("watchedWith");
  });

  it("keeps only the corrections that fit the line, and drops a draft whose line is too long", () => {
    storeHolding({ film, rating: 4, text: "", detailsLine: "at home", detailsFix: { cut: null, moved: [{ text: "Maya", to: "where" }] } });
    expect(readDraft()?.detailsFix).toEqual({});
    storeHolding({ film, rating: 4, text: "", detailsLine: "a".repeat(LOG_DETAILS_LINE_MAX_CHARS + 1) });
    expect(readDraft()).toBeNull();
  });

  it("loads a draft saved before the spoiler mark existed", () => {
    storeHolding({ film, rating: 4, text: "Good.", howWatched: "home", cut: null, didNotFinish: false, onlyMe: true });
    expect(readDraft()?.spoilers).toBe(false);
  });

  it("drops a draft with a written detail longer than a log may carry", () => {
    storeHolding({ film, rating: 4, text: "", where: "a".repeat(LOG_WHERE_MAX_CHARS + 1) });
    expect(readDraft()).toBeNull();
  });

  it("drops a draft whose choices are not true or false", () => {
    storeHolding({ film, rating: 4, text: "", didNotFinish: "yes" });
    expect(readDraft()).toBeNull();
  });
});
