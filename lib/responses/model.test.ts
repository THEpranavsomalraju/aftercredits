import { describe, expect, it } from "vitest";
import { RESPONSES_KEPT_MAX, THANKS_NAMES_SHOWN } from "@/lib/config";
import {
  canRespond,
  firstName,
  joinNames,
  NO_RESPONSES,
  parseResponses,
  responseNote,
  showsThanksReceived,
  respond,
  responseTo,
  thanksNames,
  writersNotForMe,
  type ReviewResponse,
} from "./model";

const theirs = { id: "r1", author: "marlowe" };

describe("respond", () => {
  it("keeps a thank with the review and its writer", () => {
    const all = respond(NO_RESPONSES, theirs, "thanks", "me");
    expect(all).toEqual([{ reviewId: "r1", kind: "thanks", writer: "marlowe" }]);
    expect(responseTo(all, "r1")).toBe("thanks");
  });

  it("holds one response to a review: the new one takes the place of the old", () => {
    const thanked = respond(NO_RESPONSES, theirs, "thanks", null);
    const less = respond(thanked, theirs, "less", null);
    expect(less).toEqual([{ reviewId: "r1", kind: "less", writer: "marlowe" }]);
  });

  it("takes a response back, and keeps no entry for it", () => {
    const thanked = respond(NO_RESPONSES, theirs, "thanks", null);
    expect(respond(thanked, theirs, null, null)).toEqual([]);
  });

  it("keeps each review's response apart", () => {
    const all = respond(respond(NO_RESPONSES, theirs, "thanks", null), { id: "r2", author: "bo" }, "less", null);
    expect(responseTo(all, "r1")).toBe("thanks");
    expect(responseTo(all, "r2")).toBe("less");
    expect(responseTo(all, "r3")).toBeNull();
  });

  it("changes nothing on the reader's own review", () => {
    expect(respond(NO_RESPONSES, theirs, "thanks", "marlowe")).toBe(NO_RESPONSES);
    expect(respond(NO_RESPONSES, theirs, "less", "marlowe")).toBe(NO_RESPONSES);
    expect(canRespond(theirs, "marlowe")).toBe(false);
    expect(canRespond(theirs, "someone_else")).toBe(true);
    expect(canRespond(theirs, null)).toBe(true);
  });

  it("hands back the very same list when nothing changes", () => {
    const thanked = respond(NO_RESPONSES, theirs, "thanks", null);
    expect(respond(thanked, theirs, "thanks", null)).toBe(thanked);
    expect(respond(NO_RESPONSES, theirs, null, null)).toBe(NO_RESPONSES);
    expect(respond(NO_RESPONSES, { id: "", author: "bo" }, "thanks", null)).toBe(NO_RESPONSES);
  });

  it("lets go of the oldest when the list is full", () => {
    let all: ReviewResponse[] = NO_RESPONSES;
    for (let n = 0; n <= RESPONSES_KEPT_MAX; n++) all = respond(all, { id: `r${n}`, author: "bo" }, "thanks", null);
    expect(all).toHaveLength(RESPONSES_KEPT_MAX);
    expect(responseTo(all, "r0")).toBeNull();
    expect(responseTo(all, `r${RESPONSES_KEPT_MAX}`)).toBe("thanks");
  });
});

describe("writersNotForMe", () => {
  it("names each writer marked once, and nobody who was only thanked", () => {
    const all: ReviewResponse[] = [
      { reviewId: "r1", kind: "less", writer: "bo" },
      { reviewId: "r2", kind: "thanks", writer: "marlowe" },
      { reviewId: "r3", kind: "less", writer: "bo" },
      { reviewId: "r4", kind: "less", writer: "cy" },
    ];
    expect(writersNotForMe(all)).toEqual(["bo", "cy"]);
    expect(writersNotForMe(NO_RESPONSES)).toEqual([]);
  });

  it("forgets a writer when the reader takes it back", () => {
    const less = respond(NO_RESPONSES, theirs, "less", null);
    expect(writersNotForMe(less)).toEqual(["marlowe"]);
    expect(writersNotForMe(respond(less, theirs, null, null))).toEqual([]);
  });
});

describe("parseResponses", () => {
  it("reads back what was kept", () => {
    const kept: ReviewResponse[] = [
      { reviewId: "r1", kind: "thanks", writer: "marlowe" },
      { reviewId: "r2", kind: "less", writer: "bo" },
    ];
    expect(parseResponses(JSON.stringify(kept))).toEqual(kept);
  });

  it("reads either reason from the old picker, or both, as one plain thank", () => {
    const old = [
      { reviewId: "r1", said: ["changed"] },
      { reviewId: "r2", said: ["noticed"] },
      { reviewId: "r3", said: ["changed", "noticed"] },
    ];
    expect(parseResponses(JSON.stringify(old))).toEqual([
      { reviewId: "r1", kind: "thanks" },
      { reviewId: "r2", kind: "thanks" },
      { reviewId: "r3", kind: "thanks" },
    ]);
  });

  it("gives nothing for text that is not a list", () => {
    expect(parseResponses("{not json")).toBe(NO_RESPONSES);
    expect(parseResponses('{"reviewId":"r1"}')).toBe(NO_RESPONSES);
    expect(parseResponses("[]")).toBe(NO_RESPONSES);
  });

  it("drops an entry that is not one of ours, and keeps the rest", () => {
    const text = JSON.stringify([
      { reviewId: "r1", kind: "thanks", writer: "marlowe" },
      { reviewId: "r2", kind: "liked" },
      { reviewId: "r3", said: ["liked"] },
      { reviewId: "r4", said: [] },
      // "Not for me" means nothing without the writer it is about.
      { reviewId: "r5", kind: "less" },
      { kind: "thanks" },
      null,
      "r6",
    ]);
    expect(parseResponses(text)).toEqual([{ reviewId: "r1", kind: "thanks", writer: "marlowe" }]);
  });

  it("keeps a review once: the first entry for it", () => {
    const text = JSON.stringify([
      { reviewId: "r1", kind: "thanks", writer: "marlowe" },
      { reviewId: "r1", kind: "less", writer: "marlowe" },
    ]);
    expect(parseResponses(text)).toEqual([{ reviewId: "r1", kind: "thanks", writer: "marlowe" }]);
  });
});

describe("what the writer reads", () => {
  it("joins names the way a sentence does", () => {
    expect(joinNames([])).toBe("");
    expect(joinNames(["ann"])).toBe("ann");
    expect(joinNames(["ann", "bo"])).toBe("ann and bo");
    expect(joinNames(["ann", "bo", "cy"])).toBe("ann, bo and cy");
  });

  it("names everyone until there are two or more others to count", () => {
    const names = ["ann", "bo", "cy", "di", "ed", "flo"];
    expect(thanksNames(names.slice(0, THANKS_NAMES_SHOWN + 1), false)).toEqual({ named: names.slice(0, THANKS_NAMES_SHOWN + 1), others: 0 });
    expect(thanksNames(names, false)).toEqual({ named: names.slice(0, THANKS_NAMES_SHOWN), others: names.length - THANKS_NAMES_SHOWN });
  });

  it("names everyone once the others are opened", () => {
    const names = ["ann", "bo", "cy", "di", "ed", "flo"];
    expect(thanksNames(names, true)).toEqual({ named: names, others: 0 });
  });
});

describe("firstName", () => {
  it("is the first word of a name, and the whole of a username", () => {
    expect(firstName("Ines Marchetti")).toBe("Ines");
    expect(firstName("marlowe")).toBe("marlowe");
    expect(firstName("  Ines  Marchetti ")).toBe("Ines");
  });
});

describe("responseNote", () => {
  const name = "marlowe";

  describe("while a thank is only kept in the reader's browser", () => {
    const off = { name, reachesWriter: false };

    it("says where a thank is kept, and never that the writer sees it now", () => {
      const before = responseNote({ ...off, said: null, place: "page" });
      const after = responseNote({ ...off, said: "thanks", place: "page" });
      expect(before).toBe("A thank stays in this browser for now. Once thanks are sent, marlowe sees your name. “Not for me” is never sent.");
      expect(after).toBe("Kept in this browser for now. Once thanks are sent, marlowe sees your name.");
      for (const line of [before, after]) expect(line).not.toMatch(/only marlowe sees/i);
    });

    it("says nothing in a list until something is pressed", () => {
      expect(responseNote({ ...off, said: null, place: "row" })).toBe("");
      expect(responseNote({ ...off, said: "thanks", place: "row" })).toContain("this browser");
    });
  });

  describe("once thanks reach the writer", () => {
    const on = { name, reachesWriter: true };

    it("says the writer sees the reader's name and nobody else does", () => {
      expect(responseNote({ ...on, said: null, place: "page" })).toBe("If you thank marlowe, only marlowe sees your name. Nobody sees “Not for me”.");
      expect(responseNote({ ...on, said: "thanks", place: "page" })).toBe("Only marlowe sees your name.");
      expect(responseNote({ ...on, said: null, place: "row" })).toBe("");
    });
  });

  it("says the same about “Not for me” either way, because that is true today", () => {
    for (const reachesWriter of [false, true]) {
      for (const place of ["page", "row"] as const) {
        expect(responseNote({ name, said: "less", place, reachesWriter })).toBe("You’ll see fewer reviews from marlowe.");
      }
    }
  });
});

describe("showsThanksReceived", () => {
  it("is only for the made-up stand-in log while no thank can have arrived", () => {
    expect(showsThanksReceived(false, false)).toBe(true);
    expect(showsThanksReceived(true, false)).toBe(false);
  });

  it("is for everyone's own reviews once thanks reach the writer", () => {
    expect(showsThanksReceived(true, true)).toBe(true);
    expect(showsThanksReceived(false, true)).toBe(true);
  });
});
