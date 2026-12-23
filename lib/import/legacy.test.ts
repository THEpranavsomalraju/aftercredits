import { describe, expect, it } from "vitest";
import { LOG_STORED_TEXT_MAX_CHARS, LOGS_MAX, REVIEW_MIN_CHARS } from "@/lib/config";
import { canBePublished, parseLogs, undoLogs } from "@/lib/logs/mine";
import { logsFromKept } from "./legacy";

// Every film and review here is made up. These are entries as an older import kept them.
const THEN = "2026-11-01T10:00:00.000Z";
const LONG = "I kept thinking about the ferry. ".repeat(REVIEW_MIN_CHARS).slice(0, REVIEW_MIN_CHARS + 5);

const orbit = { tmdbId: 1, title: "A Quiet Orbit", year: 2019, poster: "https://image.tmdb.org/t/p/w500/o.jpg", rating: 4.5, importId: "old", importedAt: THEN };
const halogen = { tmdbId: 2, title: "Halogen", importId: "old", importedAt: THEN };

const read = (kept: unknown) => logsFromKept(JSON.stringify(kept));

describe("logsFromKept", () => {
  it("makes one log of each kept film, under the import that brought it", () => {
    expect(read([orbit, halogen])).toEqual([
      {
        id: "kept-1",
        film: { filmId: "tmdb-1", tmdbId: 1, title: "A Quiet Orbit", year: 2019, poster: "https://image.tmdb.org/t/p/w500/o.jpg" },
        rating: 4.5,
        text: "",
        loggedAt: THEN,
        importId: "old",
      },
      { id: "kept-2", film: { filmId: "tmdb-2", tmdbId: 2, title: "Halogen" }, text: "", loggedAt: THEN, importId: "old" },
    ]);
  });

  it("brings the review, the watch date and the details of the log along, and keeps every review private", () => {
    const markup = `<b>Bold</b> & "quoted"\nSecond line.`;
    const logs = read([
      { ...orbit, review: { text: LONG, visibility: "private" }, watchedOn: "2025-06-09", log: { howWatched: "70mm", where: "The Rex", watchedWith: "Sam", onlyMe: true } },
      { ...halogen, review: { text: markup } },
    ]);
    expect(logs[0]).toMatchObject({ text: LONG, unpublished: true, watchedOn: "2025-06-09", howWatched: "70mm", where: "The Rex", watchedWith: "Sam", onlyMe: true });
    // The words are the exact characters, and stay private until the person says otherwise.
    expect(logs[1]).toMatchObject({ text: markup, unpublished: true });
    expect(canBePublished(logs[1])).toBe(false);
    expect(canBePublished({ ...logs[0], onlyMe: undefined })).toBe(true);
  });

  it("does not mark a film with no review", () => {
    expect(read([orbit])[0]).not.toHaveProperty("unpublished");
  });

  it("gives logs the log store reads back unchanged, and the old import can still be undone", () => {
    const logs = read([{ ...orbit, review: { text: LONG }, watchedOn: "2025-06-09", log: { cut: "restoration", didNotFinish: true } }, halogen]);
    expect(parseLogs(JSON.parse(JSON.stringify(logs)))).toEqual(logs);
    expect(undoLogs(logs, "old")).toEqual([]);
  });

  it("keeps a film once: the first entry for a TMDB film wins", () => {
    expect(read([orbit, { ...orbit, rating: 1 }, halogen]).map((log) => [log.id, log.rating])).toEqual([
      ["kept-1", 4.5],
      ["kept-2", undefined],
    ]);
  });

  it("drops an entry it cannot read on its own", () => {
    const logs = read([
      orbit,
      { ...halogen, tmdbId: -4 },
      { ...halogen, tmdbId: 3, title: "" },
      { ...halogen, tmdbId: 4, rating: 99 },
      { ...halogen, tmdbId: 5, importedAt: "last week" },
      { ...halogen, tmdbId: 6, importId: undefined },
      { ...halogen, tmdbId: 7, poster: "https://example.test/evil.png" },
      { ...halogen, tmdbId: 8, watchedOn: "9 June" },
      { ...halogen, tmdbId: 9, review: { text: "a".repeat(LOG_STORED_TEXT_MAX_CHARS + 1) } },
      "nonsense",
      null,
      halogen,
    ]);
    expect(logs.map((log) => log.id)).toEqual(["kept-1", "kept-2"]);
  });

  it("never throws: text that is not a list gives no logs", () => {
    for (const text of [null, "", "{not json", "null", '{"films":[]}', '"imported"', "7"]) {
      expect(logsFromKept(text)).toEqual([]);
    }
    expect(read([])).toEqual([]);
  });

  it("stops at the most logs a log may hold", () => {
    const many = Array.from({ length: LOGS_MAX + 2 }, (_, n) => ({ ...halogen, tmdbId: n + 1 }));
    expect(read(many)).toHaveLength(LOGS_MAX);
  });
});
