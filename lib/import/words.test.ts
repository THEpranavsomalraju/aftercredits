import { describe, expect, it } from "vitest";
import type { KeepSummary } from "./whole";
import { IMPORT_ASIDE_MAX, LIST_FILMS_MAX, LISTS_MAX, LOGS_MAX, LOGS_TOTAL_CHARS_MAX, SAVED_FILMS_MAX } from "@/lib/config";
import { formatCount } from "@/lib/format";
import { askedToWait, readyInWords, undoneInWords, undoQuestion, keptInBrowser, notSavedYet, nothingLeftOut, progressInWords, refusedInWords, savedSoFar, stillToFind, summaryInWords } from "./words";

const nothing: KeepSummary = {
  films: { added: 0, logs: 0, published: 0, keptPrivate: 0, updated: 0, alreadyKept: 0, noRoom: 0, ratingsLeftOut: 0, skipped: 0 },
  want: { added: 0, alreadySaved: 0, alreadyLogged: 0, noRoom: 0 },
  lists: { added: 0, alreadyHere: 0, noRoom: 0, filmsNoRoom: 0 },
  aside: { added: 0, noRoom: 0 },
};

describe("readyInWords", () => {
  it("names only what there is, each film with where it will go when there is more than one place, joined like a sentence", () => {
    expect(readyInWords({ films: 37, want: 9, lists: 2 })).toBe("37 films for your log, 9 for Want to watch and 2 lists");
    expect(readyInWords({ films: 11, want: 3, lists: 0 })).toBe("11 films for your log and 3 for Want to watch");
    expect(readyInWords({ films: 1, want: 1, lists: 1 })).toBe("1 film for your log, 1 for Want to watch and 1 list");
    expect(readyInWords({ films: 1, want: 0, lists: 0 })).toBe("1 film");
    expect(readyInWords({ films: 12, want: 0, lists: 0 })).toBe("12 films");
    expect(readyInWords({ films: 12, want: 0, lists: 2 })).toBe("12 films for your log and 2 lists");
    expect(readyInWords({ films: 0, want: 0, lists: 0 })).toBe("");
  });

  it("names the films once, by whichever comes first", () => {
    expect(readyInWords({ films: 0, want: 1, lists: 0 })).toBe("1 film for Want to watch");
    expect(readyInWords({ films: 0, want: 4, lists: 1 })).toBe("4 films for Want to watch and 1 list");
    expect(readyInWords({ films: 0, want: 0, lists: 2 })).toBe("2 lists");
  });
});

describe("undoneInWords", () => {
  const nothingStays = { logs: 0, filled: 0, lists: 0 };
  const whole = { putBack: 0, stays: nothingStays, elsewhere: false };

  it("says what was removed and where from, and nothing more when nothing was left", () => {
    expect(undoneInWords({ ...whole, films: 11, want: 3, lists: 1 })).toEqual(["Removed 11 films from your log, 3 from Want to watch and 1 list."]);
    expect(undoneInWords({ ...whole, films: 10, want: 2, lists: 0 })).toEqual(["Removed 10 films from your log and 2 from Want to watch."]);
    expect(undoneInWords({ ...whole, films: 1, want: 0, lists: 0 })).toEqual(["Removed 1 film from your log."]);
  });

  it("names the films once, by whichever comes first", () => {
    expect(undoneInWords({ ...whole, films: 0, want: 2, lists: 0 })).toEqual(["Removed 2 films from Want to watch."]);
    expect(undoneInWords({ ...whole, films: 0, want: 1, lists: 2 })).toEqual(["Removed 1 film from Want to watch and 2 lists."]);
    expect(undoneInWords({ ...whole, films: 0, want: 0, lists: 1 })).toEqual(["Removed 1 list."]);
  });

  it("says which logs are back as they were before the import gave them a watch date", () => {
    expect(undoneInWords({ ...whole, films: 3, want: 0, lists: 0, putBack: 1 })).toEqual(["Removed 3 films from your log.", "1 log the import gave a watch date is back as it was."]);
    // An import that only gave watch dates removed nothing, and that is not worth a line of its own.
    expect(undoneInWords({ ...whole, films: 0, want: 0, lists: 0, putBack: 2 })).toEqual(["2 logs the import gave a watch date are back as they were."]);
  });

  it("says each thing that was left, and why", () => {
    expect(undoneInWords({ ...whole, films: 10, want: 0, lists: 0, stays: { logs: 1, filled: 2, lists: 1 } })).toEqual([
      "Removed 10 films from your log.",
      "1 log changed since the import, so it stays.",
      "2 logs the import gave a watch date changed since, so they’re left as they are.",
      "1 list has films you added, so it stays with those.",
    ]);
    expect(undoneInWords({ ...whole, films: 0, want: 0, lists: 0, stays: { logs: 2, filled: 1, lists: 2 } })).toEqual([
      "Nothing was removed.",
      "2 logs changed since the import, so they stay.",
      "1 log the import gave a watch date changed since, so it’s left as it is.",
      "2 lists have films you added, so they stay with those.",
    ]);
  });

  it("says what a browser that did not run the import cannot undo when the account has no record of it, and where that can be undone", () => {
    expect(undoneInWords({ ...whole, films: 1, want: 0, lists: 0, elsewhere: true })).toEqual([
      "Removed 1 film from your log.",
      "Only the browser that ran that import knows everything it added.",
      "Films and lists restored from a Halation download can’t be told from your own here, so they stay. Undo the import in that browser to remove them.",
      "A watch date the import gave a log you already had stays too.",
    ]);
  });
});

describe("undoQuestion", () => {
  const asks = (films: number, want: number, lists: number) => undoQuestion({ films, want, lists, putBack: 1 });

  it("asks with what the import added and where each thing is, and the button says it removes them", () => {
    expect(asks(10, 2, 0)).toEqual({ question: "Remove what your last import added: 10 films from your log and 2 from Want to watch?", button: "Remove them" });
    expect(asks(11, 3, 1).question).toBe("Remove what your last import added: 11 films from your log, 3 from Want to watch and 1 list?");
    expect(asks(12, 0, 0).question).toBe("Remove what your last import added: 12 films from your log?");
    expect(asks(12, 0, 2).question).toBe("Remove what your last import added: 12 films from your log and 2 lists?");
  });

  it("asks about one film, or one of each, in the same words", () => {
    expect(asks(1, 0, 0)).toEqual({ question: "Remove what your last import added: 1 film from your log?", button: "Remove them" });
    expect(asks(1, 2, 0).question).toBe("Remove what your last import added: 1 film from your log and 2 from Want to watch?");
    expect(asks(1, 1, 1).question).toBe("Remove what your last import added: 1 film from your log, 1 from Want to watch and 1 list?");
  });

  it("names the films once when none of them are in the log", () => {
    expect(asks(0, 2, 0).question).toBe("Remove what your last import added: 2 films from Want to watch?");
    expect(asks(0, 1, 0).question).toBe("Remove what your last import added: 1 film from Want to watch?");
    expect(asks(0, 0, 1).question).toBe("Remove what your last import added: 1 list?");
  });

  it("asks about the watch dates when the import added nothing else", () => {
    expect(undoQuestion({ films: 0, want: 0, lists: 0, putBack: 1 })).toEqual({ question: "Take back the watch date your last import gave 1 log?", button: "Undo it" });
    expect(undoQuestion({ films: 0, want: 0, lists: 0, putBack: 12 })).toEqual({ question: "Take back the watch dates your last import gave 12 logs?", button: "Undo it" });
  });

  it("still asks in whole words when nothing it would take can be counted", () => {
    expect(undoQuestion({ films: 0, want: 0, lists: 0, putBack: 0 })).toEqual({ question: "Undo your last import?", button: "Undo it" });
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
    expect(headline).toBe("3 new logs are in your log.");
    expect(details).toEqual(["25 logs were in your log already and haven’t changed."]);
  });

  it("says what happened to the reviews: published, or kept private", () => {
    const { details } = summaryInWords({ ...nothing, films: { ...nothing.films, added: 9, logs: 9, published: 4, keptPrivate: 1 } });
    expect(details).toEqual([
      "4 reviews are published.",
      "1 review is private. You can publish it from your log.",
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
      "1 film for Want to watch is already in your log and was left out.",
    ]);
  });

  it("says a log was given a watch date, on its own or beside new logs", () => {
    expect(summaryInWords({ ...nothing, films: { ...nothing.films, updated: 3 } }).headline).toBe("3 logs in your log have a watch date now.");
    const beside = summaryInWords({ ...nothing, films: { ...nothing.films, added: 1, logs: 1, updated: 1 } });
    expect(beside.details).toEqual(["1 log that had no watch date has one now."]);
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
      "1 film has two ratings in the file. The one from the latest dated viewing was kept.",
      "2 films you skipped were left out.",
      `2 logs didn’t fit. Your log holds ${formatCount(LOGS_MAX)}.`,
      `1 film didn’t fit in Want to watch, which holds ${formatCount(SAVED_FILMS_MAX)}.`,
      `3 lists didn’t fit. You can have ${formatCount(LISTS_MAX)} lists.`,
      `4 films didn’t fit in the list. A list holds ${formatCount(LIST_FILMS_MAX)} films.`,
      "3 films weren’t found. They’re set aside to find later.",
      `1 more film wasn’t found and didn’t fit with the ones set aside, which hold ${formatCount(IMPORT_ASIDE_MAX)}.`,
    ]);
  });

  const everything: KeepSummary = {
    films: { added: 2, logs: 3, published: 2, keptPrivate: 2, updated: 2, alreadyKept: 2, noRoom: 2, ratingsLeftOut: 2, skipped: 2 },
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
    expect(nothingLeftOut(added, 0)).toBe("Every rating, watch date, rewatch, tag and review read from the file is on its log.");
  });

  it("says nothing when anything was left out, skipped by the reader, or nothing was added", () => {
    expect(nothingLeftOut(added, 1)).toBe("");
    expect(nothingLeftOut({ ...added, films: { ...added.films, ratingsLeftOut: 1 } }, 0)).toBe("");
    expect(nothingLeftOut({ ...added, films: { ...added.films, skipped: 1 } }, 0)).toBe("");
    expect(nothingLeftOut({ ...added, aside: { added: 1, noRoom: 0 } }, 0)).toBe("");
    expect(nothingLeftOut(nothing, 0)).toBe("");
  });
});

describe("stillToFind", () => {
  it("counts the films set aside", () => {
    expect(stillToFind(1)).toBe("1 film still to find");
    expect(stillToFind(3)).toBe("3 films still to find");
  });
});

describe("an import on its way to the account", () => {
  it("says how many of how many logs", () => {
    expect(progressInWords(0, 1000)).toBe("0 of 1,000 logs");
    expect(progressInWords(350, 1000)).toBe("350 of 1,000 logs");
    expect(progressInWords(1, 1)).toBe("1 of 1 log");
  });

  it("says how many logs are in the account when it did not take them all", () => {
    expect(savedSoFar(788, 1000)).toBe("788 of 1,000 logs are in your account.");
    expect(savedSoFar(0, 1)).toBe("0 of 1 log is in your account.");
  });

  it("counts the logs that another try may save", () => {
    expect(notSavedYet(212)).toBe("212 logs aren’t saved yet.");
    expect(notSavedYet(1)).toBe("1 log isn’t saved yet.");
  });
});

describe("refusedInWords", () => {
  it("says nothing when nothing was refused", () => {
    expect(refusedInWords({})).toEqual([]);
    expect(refusedInWords({ full: 0 })).toEqual([]);
  });

  it("gives each reason its own line and count, and never suggests trying again", () => {
    const lines = refusedInWords({ other: 2, "too-much-text": 1, full: 1200, "film-not-found": 3 });
    expect(lines).toEqual([
      "3 logs weren’t saved. Their films can’t be added here.",
      `1,200 logs weren’t saved. Your log is full at ${formatCount(LOGS_MAX)}.`,
      `1 log wasn’t saved. Your reviews are at their limit of ${formatCount(LOGS_TOTAL_CHARS_MAX)} characters.`,
      "2 logs weren’t saved. Trying again won’t add them.",
    ]);
    for (const line of lines) expect(line).not.toMatch(/Try again/);
  });

  it("speaks of one log as one", () => {
    expect(refusedInWords({ "film-not-found": 1 })).toEqual(["1 log wasn’t saved. Its film can’t be added here."]);
    expect(refusedInWords({ other: 1 })).toEqual(["1 log wasn’t saved. Trying again won’t add it."]);
  });
});

describe("keptInBrowser", () => {
  const withAdded = (want: number, lists: number, aside: number): KeepSummary => ({
    ...nothing,
    want: { ...nothing.want, added: want },
    lists: { ...nothing.lists, added: lists },
    aside: { ...nothing.aside, added: aside },
  });

  it("says nothing when the import added only logs", () => {
    expect(keptInBrowser(nothing)).toBe("");
  });

  it("names what the import added that this browser keeps", () => {
    expect(keptInBrowser(withAdded(4, 0, 0))).toBe("Want to watch is kept in this browser.");
    expect(keptInBrowser(withAdded(0, 2, 0))).toBe("Your lists are kept in this browser.");
    expect(keptInBrowser(withAdded(0, 0, 1))).toBe("The films set aside are kept in this browser.");
    expect(keptInBrowser(withAdded(4, 2, 0))).toBe("Want to watch and your lists are kept in this browser.");
    expect(keptInBrowser(withAdded(4, 2, 7))).toBe("Want to watch, your lists and the films set aside are kept in this browser.");
  });

  it("leaves Want to watch out where the account keeps it", () => {
    expect(keptInBrowser(withAdded(4, 0, 0), true)).toBe("");
    expect(keptInBrowser(withAdded(4, 2, 7), true)).toBe("Your lists and the films set aside are kept in this browser.");
  });

  it("leaves the lists out where the account keeps them", () => {
    expect(keptInBrowser(withAdded(0, 2, 0), false, true)).toBe("");
    expect(keptInBrowser(withAdded(4, 2, 0), false, true)).toBe("Want to watch is kept in this browser.");
    expect(keptInBrowser(withAdded(4, 2, 7), true, true)).toBe("The films set aside are kept in this browser.");
    expect(keptInBrowser(withAdded(4, 2, 0), true, true)).toBe("");
  });
});

describe("askedToWait", () => {
  it("says when to try again, in whole minutes, rounded up", () => {
    expect(askedToWait(90_000)).toBe("The site asked for a pause. Try again in 2 minutes.");
    expect(askedToWait(300_000)).toBe("The site asked for a pause. Try again in 5 minutes.");
    expect(askedToWait(61_000)).toBe("The site asked for a pause. Try again in 2 minutes.");
    expect(askedToWait(60_000)).toBe("The site asked for a pause. Try again in a minute.");
  });

  it("does not make up a time when the server gave none", () => {
    expect(askedToWait(null)).toBe("The site asked for a pause. Try again in a few minutes.");
  });
});
