import { describe, expect, it } from "vitest";
import type { KeepSummary } from "./whole";
import { countsInWords, stillToFind, summaryInWords } from "./words";

const nothing: KeepSummary = {
  films: { added: 0, updated: 0, alreadyKept: 0, noRoom: 0 },
  want: { added: 0, alreadySaved: 0, alreadyLogged: 0, noRoom: 0 },
  lists: { added: 0, alreadyHere: 0, noRoom: 0, filmsNoRoom: 0 },
  aside: { added: 0, noRoom: 0 },
};

describe("countsInWords", () => {
  it("names only what there is, joined like a sentence", () => {
    expect(countsInWords({ films: 37, want: 9, lists: 2 })).toBe("37 films, 9 films for Want to watch and 2 lists");
    expect(countsInWords({ films: 1, want: 0, lists: 1 })).toBe("1 film and 1 list");
    expect(countsInWords({ films: 0, want: 1, lists: 0 })).toBe("1 film for Want to watch");
    expect(countsInWords({ films: 0, want: 0, lists: 0 })).toBe("");
  });
});

describe("summaryInWords", () => {
  it("leads with what a newer export changed", () => {
    const { headline } = summaryInWords({ ...nothing, films: { added: 12, updated: 3, alreadyKept: 25, noRoom: 0 } });
    expect(headline).toBe("12 new films, 3 updated.");
  });

  it("counts Want to watch and lists beside the films", () => {
    const summary = { ...nothing, films: { ...nothing.films, added: 40 }, want: { ...nothing.want, added: 9, alreadyLogged: 1 }, lists: { ...nothing.lists, added: 2 } };
    const { headline, details } = summaryInWords(summary);
    expect(headline).toBe("40 new films, 9 added to Want to watch, 2 lists.");
    expect(details).toEqual(["1 film you saved for later is one you have logged, so it was left out of Want to watch."]);
  });

  it("says so plainly when nothing changed", () => {
    const { headline, details } = summaryInWords({ ...nothing, films: { ...nothing.films, alreadyKept: 40 }, lists: { ...nothing.lists, alreadyHere: 2 } });
    expect(headline).toBe("Everything in this export is here already. Nothing changed.");
    expect(details).toEqual([]);
  });

  it("says what did not fit, and names each limit", () => {
    const { details } = summaryInWords({
      ...nothing,
      films: { ...nothing.films, added: 1, noRoom: 2 },
      want: { ...nothing.want, noRoom: 1 },
      lists: { ...nothing.lists, added: 1, noRoom: 3, filmsNoRoom: 4 },
      aside: { added: 3, noRoom: 1 },
    });
    expect(details).toEqual([
      "2 films did not fit. Up to 10,000 imported films can be kept for now.",
      "1 film did not fit in Want to watch, which holds up to 500.",
      "3 lists did not fit. You can have up to 20 lists.",
      "4 films did not fit in the list. A list holds up to 250 films.",
      "3 films could not be found yet. They are set aside, and you can find them whenever you like.",
      "1 more film could not be found and did not fit in the ones set aside, which holds up to 1,000.",
    ]);
  });

  it("never uses a middle dot or an arrow", () => {
    const all = summaryInWords({
      films: { added: 2, updated: 2, alreadyKept: 2, noRoom: 2 },
      want: { added: 2, alreadySaved: 2, alreadyLogged: 2, noRoom: 2 },
      lists: { added: 2, alreadyHere: 2, noRoom: 2, filmsNoRoom: 2 },
      aside: { added: 2, noRoom: 2 },
    });
    expect([all.headline, ...all.details].join(" ")).not.toMatch(/[·→←>]|Watchlist/i);
  });
});

describe("stillToFind", () => {
  it("counts the films set aside", () => {
    expect(stillToFind(1)).toBe("1 film still to find");
    expect(stillToFind(3)).toBe("3 films still to find");
  });
});
