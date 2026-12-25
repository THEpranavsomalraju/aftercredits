import { describe, expect, it } from "vitest";
import { LOG_STORED_TEXT_MAX_CHARS } from "@/lib/config";
import { brokenRule, changeFor, editOf, withChangeLaid, type LogEdit } from "./edit";
import type { MyLog } from "./mine";
import { logChangeSchema } from "./wire";

// Every film and log here is made up.
const log = (more: Partial<MyLog> = {}): MyLog => ({
  id: "00000000-0000-4000-8000-000000000001",
  film: { filmId: "tmdb-27205", tmdbId: 27205, title: "A Quiet Orbit", year: 2019 },
  watchedOn: "2026-03-01",
  rating: 4,
  text: "Slow, and right to be.",
  loggedAt: "2026-12-22T10:00:00.000Z",
  ...more,
});

/** What the window holds after the person changed `changes` in a log. */
const edited = (of: MyLog, changes: Partial<LogEdit>): LogEdit => ({ ...editOf(of), ...changes });

describe("what the window starts from", () => {
  it("is what the log says, with a choice that was left out as no", () => {
    expect(editOf(log({ detailsLine: "on 35mm at the Prism", howWatched: "35mm", where: "the Prism", spoilers: true }))).toEqual({
      rating: 4,
      watchedOn: "2026-03-01",
      text: "Slow, and right to be.",
      detailsLine: "on 35mm at the Prism",
      detailsFix: {},
      didNotFinish: false,
      onlyMe: false,
      spoilers: true,
    });
  });

  it("has no rating and no day for a log a file brought without them, and a line built from its columns", () => {
    const fromFile = log({ rating: undefined, watchedOn: undefined, text: "", where: "the Prism", rewatch: true, importId: "an-import" });
    expect(editOf(fromFile)).toMatchObject({ rating: null, watchedOn: null, detailsLine: "at the Prism, rewatch" });
  });
});

describe("what is sent when the window is saved", () => {
  it("is nothing when nothing was changed", () => {
    for (const one of [log(), log({ detailsLine: "on 35mm at the Prism" }), log({ where: "the Prism", rewatch: true }), log({ rating: undefined, didNotFinish: true })]) {
      expect(changeFor(one, editOf(one))).toBeNull();
    }
  });

  it("is only the part that differs", () => {
    const one = log({ detailsLine: "at home" });
    expect(changeFor(one, edited(one, { rating: 2.5 }))).toEqual({ rating: 2.5 });
    expect(changeFor(one, edited(one, { watchedOn: "2026-02-28" }))).toEqual({ watchedOn: "2026-02-28" });
    expect(changeFor(one, edited(one, { text: "Slower the second time." }))).toEqual({ text: "Slower the second time." });
    expect(changeFor(one, edited(one, { didNotFinish: true, rating: null }))).toEqual({ didNotFinish: true, rating: null });
    expect(changeFor(one, edited(one, { onlyMe: true }))).toEqual({ onlyMe: true });
    expect(changeFor(one, edited(one, { spoilers: true }))).toEqual({ spoilers: true });
  });

  it("leaves the words out when only the space around them differs, so they are not read again", () => {
    const one = log();
    expect(changeFor(one, edited(one, { text: "  Slow, and right to be.\n", rating: 5 }))).toEqual({ rating: 5 });
  });

  it("lets the rating of a review longer than one written here may be get fixed, by not sending the words", () => {
    const long = log({ text: "a".repeat(LOG_STORED_TEXT_MAX_CHARS), importId: "an-import" });
    const change = changeFor(long, edited(long, { rating: 1 }));
    expect(change).toEqual({ rating: 1 });
    expect(logChangeSchema.safeParse(change).success).toBe(true);
  });

  it("takes the words away, and the spoiler mark with them", () => {
    const one = log({ spoilers: true });
    expect(changeFor(one, edited(one, { text: "  " }))).toEqual({ text: "  ", spoilers: false });
  });

  it("sends the details line when it was rewritten, with what was corrected by hand", () => {
    const one = log({ detailsLine: "at home" });
    expect(changeFor(one, edited(one, { detailsLine: " on 35mm at the Prism " }))).toEqual({ detailsLine: "on 35mm at the Prism" });
    expect(changeFor(one, edited(one, { detailsFix: { howWatched: null } }))).toEqual({ detailsLine: "at home", detailsFix: { howWatched: null } });
  });

  it("takes every detail away when the line is emptied, also from a log whose details came as columns", () => {
    const one = log({ where: "the Prism", rewatch: true });
    const change = changeFor(one, edited(one, { detailsLine: "" }));
    expect(change).toEqual({ detailsLine: null, howWatched: null, cut: null, versionNote: null, where: null, watchedWith: null, rewatch: false });
    expect(withChangeLaid(one, logChangeSchema.parse(change))).toEqual(log());
  });

  it("is always a body PATCH /me/logs/:id takes", () => {
    const one = log({ detailsLine: "at home", spoilers: true });
    const all = changeFor(one, { rating: null, watchedOn: null, text: "New words.", detailsLine: "on 35mm with Maya, again", detailsFix: {}, didNotFinish: true, onlyMe: true, spoilers: false });
    expect(logChangeSchema.safeParse(all).success).toBe(true);
  });
});

describe("a log with a change laid over it", () => {
  const lay = (of: MyLog, change: unknown) => withChangeLaid(of, logChangeSchema.parse(change));

  it("keeps what the change does not name, and leaves out what it empties or answers no", () => {
    const one = log({ onlyMe: true, where: "the Prism", detailsLine: "at the Prism" });
    expect(lay(one, { rating: 2 })).toEqual({ ...one, rating: 2 });
    expect(lay(one, { onlyMe: false, rating: null, didNotFinish: true })).toEqual(log({ rating: undefined, didNotFinish: true, where: "the Prism", detailsLine: "at the Prism" }));
    expect("rating" in lay(one, { rating: null, didNotFinish: true })).toBe(false);
  });

  it("sorts a new details line the way the server does", () => {
    expect(lay(log({ where: "the Prism" }), { detailsLine: "on 35mm with Maya, again" })).toMatchObject({
      detailsLine: "on 35mm with Maya, again",
      howWatched: "35mm",
      watchedWith: "Maya",
      rewatch: true,
    });
    expect("where" in lay(log({ where: "the Prism" }), { detailsLine: "on 35mm" })).toBe(false);
  });

  it("drops the spoiler mark when the words go, and keeps it when they change", () => {
    const marked = log({ spoilers: true });
    expect("spoilers" in lay(marked, { text: "" })).toBe(false);
    expect(lay(marked, { text: "Other words." }).spoilers).toBe(true);
  });

  it("never changes the log it was given", () => {
    const one = log();
    const before = JSON.stringify(one);
    lay(one, { rating: 1, text: "", detailsLine: "at home" });
    expect(JSON.stringify(one)).toBe(before);
  });
});

describe("the log window's two rules", () => {
  it("refuses taking the rating off a finished film, and the day off a log made here", () => {
    expect(brokenRule(log(), log({ rating: undefined }))).toBe("Pick a rating.");
    expect(brokenRule(log(), log({ watchedOn: undefined }))).toBe("Pick a date.");
    expect(brokenRule(log(), log({ rating: undefined, didNotFinish: true }))).toBeNull();
  });

  it("lets a log a file brought without a rating or a day be changed in every other way, and lose its day", () => {
    const fromFile = log({ rating: undefined, watchedOn: undefined, importId: "an-import" });
    expect(brokenRule(fromFile, { ...fromFile, text: "Now with words." })).toBeNull();
    expect(brokenRule(log({ importId: "an-import" }), log({ importId: "an-import", watchedOn: undefined }))).toBeNull();
  });
});
