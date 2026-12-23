import { describe, expect, it } from "vitest";
import {
  APP_ADDRESS,
  APP_NAME,
  HISTORY_PICTURE_DECADES_MAX,
  HISTORY_PICTURE_HEIGHT,
  HISTORY_PICTURE_MARGIN,
  HISTORY_PICTURE_WIDTH,
} from "@/lib/config";
import { historyPicture, pictureDecades, type PictureText } from "./picture";
import type { DecadeCount, ImportStats } from "./stats";

// Every figure here is made up.
const stats = (changes: Partial<ImportStats> = {}): ImportStats => ({
  films: 1204,
  ratings: 980,
  reviews: 41,
  publishableReviews: 12,
  averageRating: 3.62,
  watchedYears: { first: 2014, last: 2026 },
  decades: [
    { decade: 1990, count: 200 },
    { decade: 2000, count: 0 },
    { decade: 2010, count: 1004 },
  ],
  filmsWithoutYear: 0,
  ...changes,
});

const decadesFrom = (first: number, howMany: number): DecadeCount[] =>
  Array.from({ length: howMany }, (_, index) => ({ decade: first + index * 10, count: index + 1 }));

const texts = (picture: ReturnType<typeof historyPicture>) =>
  picture.parts.filter((part): part is PictureText => part.kind === "text");
const words = (picture: ReturnType<typeof historyPicture>) => texts(picture).map((text) => text.text);

describe("historyPicture", () => {
  it("is the size the config gives", () => {
    const picture = historyPicture({ stats: stats() });
    expect(picture.width).toBe(HISTORY_PICTURE_WIDTH);
    expect(picture.height).toBe(HISTORY_PICTURE_HEIGHT);
  });

  it("shows the figures on the screen, the site name and its address", () => {
    const shown = words(historyPicture({ stats: stats() }));
    expect(shown).toEqual(
      expect.arrayContaining(["1,204", "films", "980", "41", "3.6", "Watched from 2014 to 2026", "1990s", "200", "1,004", APP_NAME, APP_ADDRESS]),
    );
  });

  it("says film for one film and gives a single year once", () => {
    const shown = words(historyPicture({ stats: stats({ films: 1, watchedYears: { first: 2026, last: 2026 } }) }));
    expect(shown).toContain("film");
    expect(shown).toContain("Watched in 2026");
  });

  it("leaves out the years when the file has no watch dates", () => {
    const shown = words(historyPicture({ stats: stats({ watchedYears: null }) }));
    expect(shown.some((line) => line.startsWith("Watched"))).toBe(false);
  });

  it("uses the accent color once, for the star by the average rating", () => {
    const accented = historyPicture({ stats: stats() }).parts.filter((part) => part.color === "accent");
    expect(accented).toHaveLength(1);
    expect(accented[0].kind).toBe("star");
  });

  it("has no star when nothing is rated", () => {
    const picture = historyPicture({ stats: stats({ ratings: 0, averageRating: null }) });
    expect(picture.parts.some((part) => part.kind === "star")).toBe(false);
    expect(words(picture)).toContain("None yet");
  });

  it("adds the films saved for later and the lists only when there are some", () => {
    expect(words(historyPicture({ stats: stats(), wanted: 412, lists: 1 }))).toContain("412 in Want to watch  ·  1 list");
    expect(words(historyPicture({ stats: stats(), lists: 9 }))).toContain("9 lists");
    expect(words(historyPicture({ stats: stats() })).some((line) => line.includes("list"))).toBe(false);
  });

  it("leaves the chart out when no film has a year", () => {
    const picture = historyPicture({ stats: stats({ decades: [] }) });
    expect(words(picture)).not.toContain("Films by release decade");
    expect(picture.parts.some((part) => part.kind === "box")).toBe(false);
  });

  it("gives the busiest decade the full bar and an empty decade none", () => {
    const bars = historyPicture({ stats: stats() }).parts.filter((part) => part.kind === "box" && part.color === "soft");
    const tracks = historyPicture({ stats: stats() }).parts.filter((part) => part.kind === "box" && part.color === "raised");
    expect(tracks).toHaveLength(3);
    expect(bars).toHaveLength(2);
    expect(Math.max(...bars.map((bar) => (bar.kind === "box" ? bar.width : 0)))).toBe(tracks[0].kind === "box" ? tracks[0].width : -1);
  });

  it.each([
    ["a short history", stats({ films: 3, decades: decadesFrom(2020, 1) }), 0, 0],
    ["a long history", stats({ films: 123456, ratings: 123456, reviews: 123456, decades: decadesFrom(1880, 15) }), 12345, 1234],
  ])("keeps every part of %s inside the margins and no rows on top of each other", (_name, given, wanted, lists) => {
    const picture = historyPicture({ stats: given, wanted, lists });
    const low = HISTORY_PICTURE_MARGIN;
    for (const part of picture.parts) {
      const top = part.kind === "text" ? part.y - part.size : part.y;
      const bottom = part.kind === "text" ? part.y : part.y + (part.kind === "box" ? part.height : part.size);
      expect(top).toBeGreaterThanOrEqual(low - 1);
      expect(bottom).toBeLessThanOrEqual(HISTORY_PICTURE_HEIGHT - low);
      if (part.kind === "text") {
        const left = part.align === "left" ? part.x : part.x - part.maxWidth;
        expect(left).toBeGreaterThanOrEqual(low - 8);
        expect(left + part.maxWidth).toBeLessThanOrEqual(HISTORY_PICTURE_WIDTH - low);
      }
    }

    // Chart rows: each decade label sits at least its own height below the one before, and all sit above the site name.
    const labels = texts(picture).filter((text) => /^(Before \d{4}|\d{4}s)$/.test(text.text));
    labels.slice(1).forEach((label, index) => expect(label.y - labels[index].y).toBeGreaterThanOrEqual(label.size));
    const name = texts(picture).find((text) => text.text === APP_NAME)!;
    expect(labels.at(-1)!.y).toBeLessThan(name.y - name.size);
  });
});

describe("pictureDecades", () => {
  it("names each decade when they fit", () => {
    expect(pictureDecades(decadesFrom(1990, 2))).toEqual([
      { label: "1990s", count: 1 },
      { label: "2000s", count: 2 },
    ]);
    expect(pictureDecades(decadesFrom(1930, HISTORY_PICTURE_DECADES_MAX))).toHaveLength(HISTORY_PICTURE_DECADES_MAX);
  });

  it("adds the oldest decades into one row when there are too many", () => {
    const rows = pictureDecades(decadesFrom(1880, HISTORY_PICTURE_DECADES_MAX + 3));
    expect(rows).toHaveLength(HISTORY_PICTURE_DECADES_MAX);
    // 1880s to 1910s hold 1 + 2 + 3 + 4 films.
    expect(rows[0]).toEqual({ label: "Before 1920", count: 10 });
    expect(rows[1].label).toBe("1920s");
    expect(rows.reduce((sum, row) => sum + row.count, 0)).toBe(decadesFrom(1880, HISTORY_PICTURE_DECADES_MAX + 3).reduce((sum, row) => sum + row.count, 0));
  });

  it("has no rows for no decades", () => {
    expect(pictureDecades([])).toEqual([]);
  });
});
