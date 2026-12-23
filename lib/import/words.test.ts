import { describe, expect, it } from "vitest";
import type { KeepSummary } from "./whole";
import { IMPORT_ASIDE_MAX, LIST_FILMS_MAX, LISTS_MAX, LOGS_MAX, REVIEW_MIN_CHARS, SAVED_FILMS_MAX } from "@/lib/config";
import { formatCount } from "@/lib/format";
import { countsInWords, nothingLeftOut, reviewsInWords, stillToFind, summaryInWords } from "./words";

const nothing: KeepSummary = {
  films: { added: 0, logs: 0, published: 0, keptPrivate: 0, notes: 0, updated: 0, alreadyKept: 0, noRoom: 0, ratingsLeftOut: 0, skipped: 0 },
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
  it("leads by saying the films are in the log", () => {
    const { headline } = summaryInWords({ ...nothing, films: { ...nothing.films, added: 12, logs: 12 } });
    expect(headline).toBe("12 films are in your log.");
    expect(summaryInWords({ ...nothing, films: { ...nothing.films, added: 1, logs: 1 } }).headline).toBe("1 film is in your log.");
  });

  it("says how many were new and how many were here already", () => {
    const { headline, details } = summaryInWords({ ...nothing, films: { ...nothing.films, added: 2, logs: 3, alreadyKept: 25 } });
    expect(headline).toBe("2 films are in your log.");
    expect(details).toEqual([
      "That is 3 logs: a film you watched more than once has a log for each time.",
      "25 logs were in your log already and have not changed.",
    ]);
  });

  it("says what happened to the writing: published, kept private, and the shorter notes", () => {
    const { details } = summaryInWords({ ...nothing, films: { ...nothing.films, added: 9, logs: 9, published: 4, keptPrivate: 1, notes: 2 } });
    expect(details).toEqual([
      "4 reviews are published.",
      "1 review is private. You can publish it from your log whenever you like.",
      "2 shorter pieces of writing are kept as private notes on their logs.",
    ]);
  });

  it("counts Want to watch and lists beside the films", () => {
    const summary = {
      ...nothing,
      films: { ...nothing.films, added: 40, logs: 40 },
      want: { ...nothing.want, added: 9, alreadyLogged: 1 },
      lists: { ...nothing.lists, added: 2 },
    };
    const { headline, details } = summaryInWords(summary);
    expect(headline).toBe("40 films are in your log.");
    expect(details).toEqual([
      "9 films are in Want to watch.",
      "2 lists are with your lists.",
      "1 film you saved for later is one you have logged, so it was left out of Want to watch.",
    ]);
  });

  it("says a log was given a watch date, on its own or beside new logs", () => {
    expect(summaryInWords({ ...nothing, films: { ...nothing.films, updated: 3 } }).headline).toBe("3 logs in your log have a watch date now.");
    const beside = summaryInWords({ ...nothing, films: { ...nothing.films, added: 1, logs: 1, updated: 1 } });
    expect(beside.details).toEqual(["1 log that had no watch date has one now, from this file."]);
  });

  it("says so plainly when nothing changed", () => {
    const { headline, details } = summaryInWords({ ...nothing, films: { ...nothing.films, alreadyKept: 40 }, lists: { ...nothing.lists, alreadyHere: 2 } });
    expect(headline).toBe("Everything in this file is here already. Nothing changed.");
    expect(details).toEqual([]);
  });

  it("says exactly what did not come over, and names each limit", () => {
    const { details } = summaryInWords({
      ...nothing,
      films: { ...nothing.films, added: 1, logs: 1, noRoom: 2, ratingsLeftOut: 1, skipped: 2 },
      want: { ...nothing.want, noRoom: 1 },
      lists: { ...nothing.lists, added: 1, noRoom: 3, filmsNoRoom: 4 },
      aside: { added: 3, noRoom: 1 },
    });
    expect(details).toEqual([
      "1 list is with your lists.",
      "1 film has one rating in the file\u2019s list of ratings and another on its latest dated viewing. The viewing\u2019s rating was kept and the other was left out.",
      "2 films you skipped were left out.",
      `2 logs did not fit. Your log holds up to ${formatCount(LOGS_MAX)} for now.`,
      `1 film did not fit in Want to watch, which holds up to ${formatCount(SAVED_FILMS_MAX)}.`,
      `3 lists did not fit. You can have up to ${formatCount(LISTS_MAX)} lists.`,
      `4 films did not fit in the list. A list holds up to ${formatCount(LIST_FILMS_MAX)} films.`,
      "3 films could not be found yet. They are set aside, and you can find them whenever you like.",
      `1 more film could not be found and did not fit in the ones set aside, which holds up to ${formatCount(IMPORT_ASIDE_MAX)}.`,
    ]);
  });

  const everything: KeepSummary = {
    films: { added: 2, logs: 3, published: 2, keptPrivate: 2, notes: 2, updated: 2, alreadyKept: 2, noRoom: 2, ratingsLeftOut: 2, skipped: 2 },
    want: { added: 2, alreadySaved: 2, alreadyLogged: 2, noRoom: 2 },
    lists: { added: 2, alreadyHere: 2, noRoom: 2, filmsNoRoom: 2 },
    aside: { added: 2, noRoom: 2 },
  };

  it("never uses a middle dot or an arrow", () => {
    const all = summaryInWords(everything);
    expect([all.headline, ...all.details].join(" ")).not.toMatch(/[·→←>]|Watchlist/i);
  });

  it("never calls a person's own films imported or brought over", () => {
    const all = summaryInWords(everything);
    expect([all.headline, ...all.details].join(" ")).not.toMatch(/imported|brought over/i);
  });
});

describe("nothingLeftOut", () => {
  const added = { ...nothing, films: { ...nothing.films, added: 3, logs: 4 } };

  it("says everything we read is on its log when nothing was left out", () => {
    expect(nothingLeftOut(added, 0)).toBe("Every rating, watch date, rewatch, tag and review we read in the file is on its log.");
  });

  it("says nothing when anything was left out, skipped by the reader, or nothing was added", () => {
    expect(nothingLeftOut(added, 1)).toBe("");
    expect(nothingLeftOut({ ...added, films: { ...added.films, ratingsLeftOut: 1 } }, 0)).toBe("");
    expect(nothingLeftOut({ ...added, films: { ...added.films, skipped: 1 } }, 0)).toBe("");
    expect(nothingLeftOut({ ...added, aside: { added: 1, noRoom: 0 } }, 0)).toBe("");
    expect(nothingLeftOut(nothing, 0)).toBe("");
  });
});

describe("reviewsInWords", () => {
  it("says how many reviews are long enough to publish, and how many are not", () => {
    expect(reviewsInWords(3, 1)).toBe(
      `3 reviews in this file are long enough to publish, which takes ${formatCount(REVIEW_MIN_CHARS)} characters. 1 shorter one stays a private note on its log either way.`,
    );
    expect(reviewsInWords(1, 0)).toBe(`1 review in this file is long enough to publish, which takes ${formatCount(REVIEW_MIN_CHARS)} characters.`);
    expect(reviewsInWords(0, 2)).toBe("2 shorter ones stay private notes on their logs either way.");
    expect(reviewsInWords(0, 0)).toBe("");
  });
});

describe("stillToFind", () => {
  it("counts the films set aside", () => {
    expect(stillToFind(1)).toBe("1 film still to find");
    expect(stillToFind(3)).toBe("3 films still to find");
  });
});
