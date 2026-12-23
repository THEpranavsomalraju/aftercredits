import { afterEach, describe, expect, it, vi } from "vitest";
import { createGradingStore, GRADING_KEY, gradingFor, parseKeptGrading, ratedSignature, type KeptGrading } from "./grading-store";

const rated = [
  { film: { filmId: "orbit" }, rating: 5 },
  { film: { filmId: "tmdb-77", tmdbId: 77 }, rating: 3.5 },
];
const kept: KeptGrading = { signature: ratedSignature(rated), lift: -0.31, ratings: 2, leftOut: 0 };

function browser(keptText: Record<string, string> = {}) {
  const items = new Map(Object.entries(keptText));
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  });
  vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {} });
  return items;
}

afterEach(() => vi.unstubAllGlobals());

describe("ratedSignature", () => {
  it("names the films and their ratings", () => {
    expect(ratedSignature(rated)).toBe("id:orbit=5 tmdb:77=3.5");
    expect(ratedSignature([])).toBe("none");
  });

  it("changes when a rating changes, a film is added, or the order changes", () => {
    const same = ratedSignature(rated);
    expect(ratedSignature([{ ...rated[0], rating: 4.5 }, rated[1]])).not.toBe(same);
    expect(ratedSignature([...rated, { film: { filmId: "kite" }, rating: 4 }])).not.toBe(same);
    expect(ratedSignature([rated[1], rated[0]])).not.toBe(same);
    expect(ratedSignature([...rated])).toBe(same);
  });
});

describe("gradingFor", () => {
  it("gives the kept grading for the rated films it was read from", () => {
    expect(gradingFor(kept, ratedSignature(rated))).toEqual({ lift: -0.31, ratings: 2, leftOut: 0 });
  });

  it("gives nothing once the rated films have changed, or when nothing is kept", () => {
    expect(gradingFor(kept, ratedSignature([rated[0]]))).toBeNull();
    expect(gradingFor(null, ratedSignature(rated))).toBeNull();
  });
});

describe("the grading store", () => {
  it("keeps a grading under its own versioned key and reads it back", () => {
    const items = browser();
    const store = createGradingStore();
    expect(store.read()).toBeNull();
    store.write(kept);
    expect(JSON.parse(items.get("grading:v1") ?? "")).toEqual(kept);
    expect(store.read()).toEqual(kept);
  });

  it("reads anything that is not a grading as nothing kept", () => {
    for (const text of ["{not json", "null", "[]", JSON.stringify({ ...kept, lift: 40 }), JSON.stringify({ ...kept, ratings: -1 }), JSON.stringify({ ...kept, signature: "" })]) {
      expect(parseKeptGrading(text)).toBeNull();
      browser({ [GRADING_KEY]: text });
      expect(createGradingStore().read()).toBeNull();
    }
  });
});
