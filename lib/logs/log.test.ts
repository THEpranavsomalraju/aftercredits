import { describe, expect, it } from "vitest";
import { REVIEW_MAX_CHARS } from "@/lib/config";
import { FILM_CUTS, HOW_WATCHED, LOG_DETAILS_LINE_MAX_CHARS, LOG_VERSION_NOTE_MAX_CHARS, LOG_WATCHED_WITH_MAX_CHARS, LOG_WHERE_MAX_CHARS } from "@/lib/config";
import {
  countsTowardEveryone,
  countsTowardTaste,
  detailsForOthers,
  logSchema,
  logStatus,
  marksSpoilers,
  savedDetailsLine,
  savedLine,
  seenLine,
  watchDetailsLine,
  whoCanSee,
} from "./log";

const full = "The second hour is the one I would keep. ".repeat(6).trim();
// The four ways the two choices can be set.
const plain = { didNotFinish: false, onlyMe: false };
const unfinished = { didNotFinish: true, onlyMe: false };
const hidden = { didNotFinish: false, onlyMe: true };
const both = { didNotFinish: true, onlyMe: true };

describe("logSchema", () => {
  it("accepts a half-star rating with no review", () => {
    expect(logSchema.safeParse({ filmId: "orbit", rating: 3.5, text: "" }).success).toBe(true);
  });

  it("rejects ratings that are not on a half star", () => {
    for (const rating of [0, 0.25, 5.5, -1, Number.NaN]) {
      expect(logSchema.safeParse({ filmId: "orbit", rating, text: "" }).success).toBe(false);
    }
  });

  it("rejects a missing film and a review that is too long", () => {
    expect(logSchema.safeParse({ filmId: "", rating: 4, text: "" }).success).toBe(false);
    expect(logSchema.safeParse({ filmId: "orbit", rating: 4, text: "a".repeat(REVIEW_MAX_CHARS + 1) }).success).toBe(false);
  });

  it("trims the review", () => {
    expect(logSchema.parse({ filmId: "orbit", rating: 4, text: "  good  " }).text).toBe("good");
  });

  it("accepts every way of watching and every cut", () => {
    for (const { id } of HOW_WATCHED) {
      expect(logSchema.safeParse({ filmId: "orbit", rating: 4, text: "", howWatched: id }).success).toBe(true);
    }
    for (const { id } of FILM_CUTS) {
      expect(logSchema.safeParse({ filmId: "orbit", rating: 4, text: "", cut: id }).success).toBe(true);
    }
  });

  it("keeps both details when both are sent, and leaves them out when neither is", () => {
    const both = logSchema.parse({ filmId: "orbit", rating: 4, text: "", howWatched: "70mm", cut: "directors" });
    expect(both.howWatched).toBe("70mm");
    expect(both.cut).toBe("directors");

    const neither = logSchema.parse({ filmId: "orbit", rating: 4, text: "" });
    expect(neither.howWatched).toBeUndefined();
    expect(neither.cut).toBeUndefined();
  });

  it("rejects a way of watching or a cut that is not on the list", () => {
    expect(logSchema.safeParse({ filmId: "orbit", rating: 4, text: "", howWatched: "imax" }).success).toBe(false);
    expect(logSchema.safeParse({ filmId: "orbit", rating: 4, text: "", cut: "On 70mm" }).success).toBe(false);
    expect(logSchema.safeParse({ filmId: "orbit", rating: 4, text: "", howWatched: null }).success).toBe(false);
  });
});

describe("logSchema, the character a database cannot keep", () => {
  it("takes U+0000 out of everything written, before trimming and before the length is counted", () => {
    const log = logSchema.parse({
      filmId: "orbit",
      rating: 4,
      text: ` \u0000 ${"a".repeat(REVIEW_MAX_CHARS)}\u0000`,
      where: "Prism\u0000 Cinema",
      watchedWith: "\u0000",
      spoilers: true,
    });
    expect(log.text).toBe("a".repeat(REVIEW_MAX_CHARS));
    expect(log.where).toBe("Prism Cinema");
    expect(log.watchedWith).toBeUndefined();
    // Words made only of that character are no words, so there is nothing to cover.
    expect(logSchema.parse({ filmId: "orbit", rating: 4, text: "\u0000", spoilers: true })).toMatchObject({ text: "", spoilers: false });
  });
});

describe("logSchema, written details", () => {
  const base = { filmId: "orbit", rating: 4, text: "" };

  it("trims each one and keeps what is left", () => {
    const log = logSchema.parse({ ...base, versionNote: " 4K restoration ", where: "  Prism Cinema", watchedWith: "Maya  " });
    expect(log.versionNote).toBe("4K restoration");
    expect(log.where).toBe("Prism Cinema");
    expect(log.watchedWith).toBe("Maya");
  });

  it("leaves out one that is missing, empty or only spaces", () => {
    const log = logSchema.parse({ ...base, versionNote: "", where: "   " });
    expect(log.versionNote).toBeUndefined();
    expect(log.where).toBeUndefined();
    expect(log.watchedWith).toBeUndefined();
  });

  it("accepts each at its limit and rejects one character more, counted after trimming", () => {
    const limits = { versionNote: LOG_VERSION_NOTE_MAX_CHARS, where: LOG_WHERE_MAX_CHARS, watchedWith: LOG_WATCHED_WITH_MAX_CHARS };
    for (const [field, max] of Object.entries(limits)) {
      expect(logSchema.safeParse({ ...base, [field]: ` ${"a".repeat(max)} ` }).success).toBe(true);
      expect(logSchema.safeParse({ ...base, [field]: "a".repeat(max + 1) }).success).toBe(false);
    }
  });

  it("rejects one that is not text", () => {
    expect(logSchema.safeParse({ ...base, where: 7 }).success).toBe(false);
    expect(logSchema.safeParse({ ...base, watchedWith: ["Maya"] }).success).toBe(false);
  });

  it("keeps markup as plain characters", () => {
    expect(logSchema.parse({ ...base, where: "<b>Prism</b>" }).where).toBe("<b>Prism</b>");
  });
});

describe("logSchema, did not finish and private", () => {
  it("turns both choices off when they are not sent", () => {
    const log = logSchema.parse({ filmId: "orbit", rating: 4, text: "" });
    expect(log.didNotFinish).toBe(false);
    expect(log.onlyMe).toBe(false);
  });

  it("needs a rating unless the film was not finished", () => {
    expect(logSchema.safeParse({ filmId: "orbit", text: "" }).success).toBe(false);
    expect(logSchema.safeParse({ filmId: "orbit", text: "", didNotFinish: false }).success).toBe(false);
    expect(logSchema.safeParse({ filmId: "orbit", text: "", onlyMe: true }).success).toBe(false);
    expect(logSchema.safeParse({ filmId: "orbit", text: "", didNotFinish: true }).success).toBe(true);
    expect(logSchema.safeParse({ filmId: "orbit", text: "", didNotFinish: true, onlyMe: true }).success).toBe(true);
  });

  it("says to pick a rating when one is missing", () => {
    const result = logSchema.safeParse({ filmId: "orbit", text: "" });
    expect(result.error?.issues[0].message).toMatch(/^Pick a rating/);
  });

  it("keeps a rating given for a film that was not finished, and still checks it", () => {
    expect(logSchema.parse({ filmId: "orbit", rating: 2, text: "", didNotFinish: true }).rating).toBe(2);
    expect(logSchema.safeParse({ filmId: "orbit", rating: 0.25, text: "", didNotFinish: true }).success).toBe(false);
    expect(logSchema.safeParse({ filmId: "orbit", rating: null, text: "", didNotFinish: true }).success).toBe(false);
  });

  it("rejects choices that are not true or false", () => {
    expect(logSchema.safeParse({ filmId: "orbit", rating: 4, text: "", didNotFinish: "yes" }).success).toBe(false);
    expect(logSchema.safeParse({ filmId: "orbit", rating: 4, text: "", onlyMe: 1 }).success).toBe(false);
  });
});

describe("logSchema, spoilers", () => {
  it("leaves the mark off when it is not sent", () => {
    expect(logSchema.parse({ filmId: "orbit", rating: 4, text: full }).spoilers).toBe(false);
  });

  it("keeps the mark on a log with something written", () => {
    expect(logSchema.parse({ filmId: "orbit", rating: 4, text: full, spoilers: true }).spoilers).toBe(true);
  });

  it("drops the mark when nothing was written", () => {
    expect(logSchema.parse({ filmId: "orbit", rating: 4, text: "   ", spoilers: true }).spoilers).toBe(false);
  });

  it("rejects a mark that is not true or false", () => {
    expect(logSchema.safeParse({ filmId: "orbit", rating: 4, text: full, spoilers: "yes" }).success).toBe(false);
  });
});

describe("marksSpoilers", () => {
  it("is true only when the mark is set and something is written", () => {
    expect(marksSpoilers({ text: "She dies.", spoilers: true })).toBe(true);
    expect(marksSpoilers({ text: "She dies.", spoilers: false })).toBe(false);
    expect(marksSpoilers({ text: "She dies." })).toBe(false);
    expect(marksSpoilers({ text: "  ", spoilers: true })).toBe(false);
  });
});

describe("countsTowardEveryone", () => {
  it("counts only a finished, public log with a review", () => {
    expect(countsTowardEveryone({ ...plain, text: full })).toBe(true);
    expect(countsTowardEveryone({ ...unfinished, text: full })).toBe(false);
    expect(countsTowardEveryone({ ...hidden, text: full })).toBe(false);
    expect(countsTowardEveryone({ ...both, text: full })).toBe(false);
  });

  it("counts a review of any length", () => {
    expect(countsTowardEveryone({ ...plain, text: "Short." })).toBe(true);
  });

  it("does not count a log without a review", () => {
    expect(countsTowardEveryone({ text: "" })).toBe(false);
    expect(countsTowardEveryone({ ...plain, text: "   " })).toBe(false);
  });

  it("reads a log without the choices as finished and public", () => {
    expect(countsTowardEveryone({ text: full })).toBe(true);
  });

  it("does not count a review the person keeps unpublished", () => {
    expect(countsTowardEveryone({ text: full, unpublished: true })).toBe(false);
    expect(countsTowardEveryone({ ...plain, text: full, unpublished: true })).toBe(false);
    expect(countsTowardEveryone({ ...plain, text: full, unpublished: false })).toBe(true);
  });
});

describe("countsTowardTaste", () => {
  it("leaves out a film that was not finished, private or not", () => {
    expect(countsTowardTaste(plain)).toBe(true);
    expect(countsTowardTaste(hidden)).toBe(true);
    expect(countsTowardTaste(unfinished)).toBe(false);
    expect(countsTowardTaste(both)).toBe(false);
    expect(countsTowardTaste({})).toBe(true);
  });
});

describe("whoCanSee", () => {
  it("keeps a private log to its author, finished or not", () => {
    expect(whoCanSee(plain)).toBe("everyone");
    expect(whoCanSee(unfinished)).toBe("everyone");
    expect(whoCanSee(hidden)).toBe("only you");
    expect(whoCanSee(both)).toBe("only you");
    expect(whoCanSee({})).toBe("everyone");
  });
});

describe("detailsForOthers", () => {
  const log = { filmId: "orbit", howWatched: "70mm", cut: "directors", versionNote: "Live score", where: "Prism Cinema", watchedWith: "Maya" } as const;

  it("leaves out who they saw it with and keeps the rest", () => {
    const shown = detailsForOthers(log);
    expect(shown).toEqual({ filmId: "orbit", howWatched: "70mm", cut: "directors", versionNote: "Live score", where: "Prism Cinema" });
    expect("watchedWith" in shown).toBe(false);
  });

  it("leaves out the details line, which can say who they saw it with", () => {
    const shown = detailsForOthers({ ...log, detailsLine: "on 70mm at Prism Cinema with Maya" });
    expect("detailsLine" in shown).toBe(false);
    expect(JSON.stringify(shown)).not.toContain("Maya");
  });

  it("leaves it out of a public log as well as a private one", () => {
    expect("watchedWith" in detailsForOthers({ ...log, onlyMe: false })).toBe(false);
    expect("watchedWith" in detailsForOthers({ ...log, onlyMe: true })).toBe(false);
  });

  it("keeps the name out of the detail line other people read", () => {
    expect(watchDetailsLine(log)).toContain("Maya");
    expect(watchDetailsLine(detailsForOthers(log))).toBe("On 70mm, director\u2019s cut; Live score; Prism Cinema");
  });

  it("does not change the log it was given", () => {
    detailsForOthers(log);
    expect(log.watchedWith).toBe("Maya");
  });
});

describe("watchDetailsLine", () => {
  it("adds the version note, where and who with, in that order", () => {
    expect(
      watchDetailsLine({ howWatched: "70mm", cut: "directors", versionNote: "4K restoration, live score", where: "Prism Cinema", watchedWith: "Maya" }),
    ).toBe("On 70mm, director\u2019s cut; 4K restoration, live score; Prism Cinema; With Maya");
  });

  it("shows a written detail on its own, and skips one that is empty or only spaces", () => {
    expect(watchDetailsLine({ where: "Prism Cinema" })).toBe("Prism Cinema");
    expect(watchDetailsLine({ watchedWith: "Maya and Jo" })).toBe("With Maya and Jo");
    expect(watchDetailsLine({ howWatched: "cinema", versionNote: "", where: "  ", watchedWith: null })).toBe("In a cinema");
  });

  it("never uses a middle dot", () => {
    const line = watchDetailsLine({ howWatched: "home", cut: "extended", versionNote: "a", where: "b", watchedWith: "c" });
    expect(line).not.toContain("\u00b7");
  });

  it("joins both details, with the cut in lower case", () => {
    expect(watchDetailsLine({ howWatched: "70mm", cut: "directors" })).toBe("On 70mm, director\u2019s cut");
    expect(watchDetailsLine({ howWatched: "home", cut: "theatrical" })).toBe("At home, theatrical");
  });

  it("shows one detail on its own", () => {
    expect(watchDetailsLine({ howWatched: "cinema" })).toBe("In a cinema");
    expect(watchDetailsLine({ cut: "restoration", howWatched: null })).toBe("Restoration");
  });

  it("is empty when neither is set", () => {
    expect(watchDetailsLine({})).toBe("");
    expect(watchDetailsLine({ howWatched: null, cut: null })).toBe("");
  });
});

describe("savedLine", () => {
  it("says whether a finished, public rating counts", () => {
    expect(savedLine(plain, true)).toBe("Your rating counts toward the Everyone score.");
    expect(savedLine(plain, false)).toBe("Your rating counts toward the Everyone score once it has a published review.");
  });

  it("never says a film that was not finished counts toward a score", () => {
    // The "Did not finish" tick already said it counts toward none.
    expect(savedLine(unfinished, false)).toBe("");
    expect(savedLine(both, false)).toBe("");
  });

  it("never says a private log counts toward a score", () => {
    expect(savedLine(hidden, false)).toBe("");
    expect(savedLine(hidden, true)).toBe("");
  });
});

describe("savedDetailsLine", () => {
  it("lists a saved log's details for its author, with who they were with", () => {
    expect(savedDetailsLine({ howWatched: "35mm", cut: "directors", where: "the Prism", watchedWith: "Maya", rewatch: true })).toBe(
      "On 35mm, director\u2019s cut; the Prism; With Maya; Rewatch",
    );
  });

  it("adds the two choices last, and is empty for a log with neither details nor choices", () => {
    expect(savedDetailsLine({ howWatched: "cinema", ...both })).toBe("In a cinema; Did not finish; Only you can see this");
    expect(savedDetailsLine({ ...hidden })).toBe("Only you can see this");
    expect(savedDetailsLine({ ...plain })).toBe("");
  });
});

describe("logSchema, the details line", () => {
  const log = (more: Record<string, unknown>) => logSchema.safeParse({ filmId: "orbit", rating: 4, text: "", ...more });

  it("keeps the line as written and sorts it into the details", () => {
    expect(log({ detailsLine: "  Netflix at home with my dad, again  " }).data).toMatchObject({
      detailsLine: "Netflix at home with my dad, again",
      howWatched: "home",
      versionNote: "Netflix",
      watchedWith: "my dad",
      rewatch: true,
    });
  });

  it("sorts the line on the server: details sent beside a line are not used", () => {
    const parsed = log({ detailsLine: "at home", howWatched: "70mm", cut: "extended", versionNote: "Sent", where: "Sent", watchedWith: "Sent" }).data;
    expect(parsed).toMatchObject({ detailsLine: "at home", howWatched: "home", rewatch: false });
    expect(parsed).not.toHaveProperty("detailsFix");
    for (const column of ["cut", "versionNote", "where", "watchedWith"] as const) expect(parsed?.[column]).toBeUndefined();
  });

  it("leaves the details as sent on a log with no line, and never marks it a rewatch", () => {
    expect(log({ howWatched: "cinema", where: "Prism Cinema", detailsLine: "   " }).data).toMatchObject({ howWatched: "cinema", where: "Prism Cinema" });
    expect(log({ howWatched: "cinema" }).data?.rewatch).toBeUndefined();
    expect(log({ detailsLine: "   " }).data).not.toHaveProperty("detailsLine", expect.anything());
  });

  it("applies what the person corrected by hand", () => {
    const fixed = log({ detailsLine: "Sam’s place, extended", detailsFix: { cut: null, moved: [{ text: "Sam’s place", to: "where" }] } });
    expect(fixed.data).toMatchObject({ where: "Sam’s place", versionNote: "extended" });
    expect(fixed.data?.cut).toBeUndefined();
  });

  it("refuses corrections that do not fit the line, that come with no line, or that carry anything else", () => {
    const refused = [
      log({ detailsLine: "at home", detailsFix: { moved: [{ text: "the Prism", to: "where" }] } }),
      log({ detailsLine: "at home", detailsFix: { cut: "extended" } }),
      log({ detailsFix: { rewatch: false } }),
    ];
    for (const result of refused) expect(result.error?.issues[0].message).toBe("The details didn\u2019t save. Check them and try again.");
    expect(log({ detailsLine: "at home", detailsFix: { howWatched: "vhs" } }).success).toBe(false);
    expect(log({ detailsLine: "at home", detailsFix: { rewatch: true } }).success).toBe(false);
    expect(log({ detailsLine: "at home", detailsFix: { where: "Anywhere" } }).success).toBe(false);
    expect(log({ detailsLine: "with Maya", detailsFix: { moved: [{ text: "Maya", to: "rating" }] } }).success).toBe(false);
  });

  it("holds the line to its limit, on one line", () => {
    expect(log({ detailsLine: "a".repeat(LOG_DETAILS_LINE_MAX_CHARS) }).success).toBe(true);
    expect(log({ detailsLine: "a".repeat(LOG_DETAILS_LINE_MAX_CHARS + 1) }).error?.issues[0].message).toBe(
      `The details can be at most ${LOG_DETAILS_LINE_MAX_CHARS} characters.`,
    );
    expect(log({ detailsLine: "at home\n with Maya\u0000" }).data).toMatchObject({ detailsLine: "at home with Maya", watchedWith: "Maya" });
  });
});

describe("logStatus", () => {
  it("names a log with a review, of any length, and one without", () => {
    expect(logStatus({ rating: 4, text: full })).toBe("Reviewed");
    expect(logStatus({ rating: 4, text: "Loved the ending." })).toBe("Reviewed");
    expect(logStatus({ rating: 4, text: "  " })).toBe("No review yet");
  });

  it("says Private review for a review the person keeps unpublished", () => {
    expect(logStatus({ rating: 4, text: full, unpublished: true })).toBe("Private review");
    // With no rating too: a review brought from a file may have none.
    expect(logStatus({ text: full, unpublished: true })).toBe("Private review");
    // Short words are a review like any other, and no words are no review.
    expect(logStatus({ rating: 4, text: "Loved the ending.", unpublished: true })).toBe("Private review");
    expect(logStatus({ rating: 4, text: "", unpublished: true })).toBe("No review yet");
  });

  it("says Private, not Private review, when the whole log is private", () => {
    expect(logStatus({ rating: 4, text: full, unpublished: true, onlyMe: true })).toBe("Private");
    expect(logStatus({ rating: 2, text: full, unpublished: true, didNotFinish: true })).toBe("Did not finish");
  });

  it("says Private for a private log, whatever was written", () => {
    for (const text of ["", "Loved the ending.", full]) {
      expect(logStatus({ rating: 4, text, onlyMe: true })).toBe("Private");
    }
  });

  it("says a rated film was not finished", () => {
    expect(logStatus({ rating: 2, text: full, didNotFinish: true })).toBe("Did not finish");
    expect(logStatus({ rating: 2, text: "", didNotFinish: true, onlyMe: true })).toBe("Private, did not finish");
  });

  it("goes back to the writing when there is no rating, because the row says it in place of the stars", () => {
    expect(logStatus({ text: "", didNotFinish: true })).toBe("No review yet");
    expect(logStatus({ text: "Gave up.", didNotFinish: true })).toBe("Reviewed");
    expect(logStatus({ text: full, didNotFinish: true })).toBe("Reviewed");
    expect(logStatus({ text: "Gave up.", didNotFinish: true, onlyMe: true })).toBe("Private");
  });
});

describe("seenLine", () => {
  it("says how it was seen, with the public details and rewatch", () => {
    expect(seenLine({ howWatched: "70mm", cut: "directors", versionNote: "New print", where: "Prism Cinema", rewatch: true })).toBe(
      "On 70mm, director’s cut; New print; Prism Cinema; Rewatch",
    );
    expect(seenLine({ howWatched: "home" })).toBe("At home");
    expect(seenLine({ rewatch: true })).toBe("Rewatch");
  });

  it("says when the writer did not finish the film", () => {
    expect(seenLine({ howWatched: "home", rewatch: true, didNotFinish: true })).toBe("At home; Rewatch; Did not finish");
    expect(seenLine({ didNotFinish: false })).toBe("");
  });

  it("never says who they saw it with", () => {
    expect(seenLine({ howWatched: "cinema", watchedWith: "Maya" })).toBe("In a cinema");
    expect(seenLine({ watchedWith: "Maya" })).toBe("");
    expect(seenLine({ howWatched: "cinema", where: "Prism Cinema", watchedWith: "Maya", rewatch: true })).not.toMatch(/Maya|With/);
  });

  it("is empty when the log says nothing", () => {
    expect(seenLine({})).toBe("");
  });
});
