import { describe, expect, it } from "vitest";
import { APPRECIATED_REVIEWS_MAX } from "@/lib/config";
import {
  canAppreciate,
  NOTHING_SAID,
  parseAppreciated,
  saidAbout,
  saidLines,
  toggleAppreciation,
  type Appreciated,
} from "./model";

const theirs = { id: "r1", author: "marlowe" };

describe("toggleAppreciation", () => {
  it("turns one on, and the other beside it", () => {
    const one = toggleAppreciation(NOTHING_SAID, theirs, "changed", "me");
    expect(saidAbout(one, "r1")).toEqual(["changed"]);
    const both = toggleAppreciation(one, theirs, "noticed", "me");
    expect(saidAbout(both, "r1")).toEqual(["changed", "noticed"]);
  });

  it("turns one off again, and keeps no entry when nothing is left", () => {
    const on = toggleAppreciation(NOTHING_SAID, theirs, "changed", null);
    expect(toggleAppreciation(on, theirs, "changed", null)).toEqual([]);
  });

  it("keeps each review's choices apart", () => {
    const all = toggleAppreciation(toggleAppreciation(NOTHING_SAID, theirs, "changed", null), { id: "r2", author: "bo" }, "noticed", null);
    expect(saidAbout(all, "r1")).toEqual(["changed"]);
    expect(saidAbout(all, "r2")).toEqual(["noticed"]);
    expect(saidAbout(all, "r3")).toEqual([]);
  });

  it("changes nothing on the reader's own review", () => {
    expect(toggleAppreciation(NOTHING_SAID, theirs, "changed", "marlowe")).toBe(NOTHING_SAID);
    expect(canAppreciate(theirs, "marlowe")).toBe(false);
    expect(canAppreciate(theirs, "someone_else")).toBe(true);
    expect(canAppreciate(theirs, null)).toBe(true);
  });

  it("changes nothing for something that is not one of the two, or not a review id", () => {
    // @ts-expect-error A like is not an appreciation.
    expect(toggleAppreciation(NOTHING_SAID, theirs, "like", null)).toBe(NOTHING_SAID);
    expect(toggleAppreciation(NOTHING_SAID, { id: "", author: "bo" }, "changed", null)).toBe(NOTHING_SAID);
  });

  it("lets go of the oldest review when the list is full", () => {
    const full: Appreciated[] = Array.from({ length: APPRECIATED_REVIEWS_MAX }, (_, i) => ({ reviewId: `old${i}`, said: ["changed"] }));
    const after = toggleAppreciation(full, theirs, "noticed", null);
    expect(after).toHaveLength(APPRECIATED_REVIEWS_MAX);
    expect(saidAbout(after, "old0")).toEqual([]);
    expect(saidAbout(after, "r1")).toEqual(["noticed"]);
  });
});

describe("parseAppreciated", () => {
  it("reads back what was kept", () => {
    const kept: Appreciated[] = [{ reviewId: "r1", said: ["changed", "noticed"] }];
    expect(parseAppreciated(JSON.stringify(kept))).toEqual(kept);
  });

  it("gives nothing for damaged text or anything that is not a list", () => {
    expect(parseAppreciated("{not json")).toBe(NOTHING_SAID);
    expect(parseAppreciated('{"r1":["changed"]}')).toBe(NOTHING_SAID);
  });

  it("drops what is not ours, entry by entry, and keeps a review once", () => {
    const kept = [
      { reviewId: "r1", said: ["changed"] },
      { reviewId: "r1", said: ["noticed"] },
      { reviewId: "r2", said: ["like"] },
      { reviewId: "r3", said: [] },
      { reviewId: "r4", said: ["noticed", "noticed"] },
      { said: ["changed"] },
      "r5",
    ];
    expect(parseAppreciated(JSON.stringify(kept))).toEqual([
      { reviewId: "r1", said: ["changed"] },
      { reviewId: "r4", said: ["noticed"] },
    ]);
  });

  it("holds no count of any kind", () => {
    const kept = [{ reviewId: "r1", said: ["changed"], count: 12, total: 40 }];
    expect(parseAppreciated(JSON.stringify(kept))).toEqual([{ reviewId: "r1", said: ["changed"] }]);
  });
});

describe("saidLines", () => {
  it("says how many people said each thing", () => {
    expect(saidLines({ changed: 2, noticed: 1 })).toEqual([
      "2 people said this changed how they saw it",
      "1 person said this noticed something they missed",
    ]);
  });

  it("leaves out what nobody said", () => {
    expect(saidLines({ changed: 0, noticed: 3 })).toEqual(["3 people said this noticed something they missed"]);
    expect(saidLines({ changed: 0, noticed: 0 })).toEqual([]);
  });
});
