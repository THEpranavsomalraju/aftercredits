import { describe, expect, it } from "vitest";
import { IMPORT_HELD_MAX_AGE_MS, IMPORT_HELD_MAX_BYTES } from "@/lib/config";
import { heldText, isHeldExpired, isTooBigToHold, readHeld } from "./held";
import type { ChosenFile } from "./sources/types";

// Every film, list and person here is made up.
const NOW = Date.UTC(2026, 11, 22, 19, 30);

const export_: ChosenFile = {
  kind: "letterboxd",
  whole: {
    films: [
      { title: "A Quiet Orbit", year: 2019, rating: 4.5, review: "Slow and sure, and the last shot earns it." },
      { title: "Halogen", year: null, rating: null, review: null },
    ],
    diary: [{ title: "A Quiet Orbit", year: 2019, watchedOn: "2024-03-02", rewatch: false, rating: 4.5, review: "Slow and sure, and the last shot earns it.", tags: ["35mm"] }],
    warnings: ["2 ratings were not between 0.5 and 5, so they were skipped."],
    wanted: [{ title: "Nine Pears", year: 2015 }],
    lists: [{ name: "Films to rewatch", description: "", url: "", films: [{ title: "Halogen", year: null, note: "The ending" }] }],
  },
  about: ["This is an export from Letterboxd."],
};

const ratings: ChosenFile = {
  kind: "imdb",
  whole: {
    films: [{ title: "Salt Road", year: 2001, rating: 3.5, review: null, imdbId: "tt0000001" }],
    diary: [],
    warnings: [],
    wanted: [],
    lists: [],
  },
  about: ["This is a ratings file from IMDb."],
};

const savedFilm = { filmId: "tmdb-101", savedAt: "2026-12-01T10:00:00.000Z", title: "Nine Pears", inCatalogue: false, year: 2015, tmdbId: 101 };

const download: ChosenFile = {
  kind: "halation",
  whole: {
    films: [
      {
        title: "A Quiet Orbit",
        year: 2019,
        rating: 5,
        review: null,
        known: { tmdbId: 7, title: "A Quiet Orbit", year: 2019 },
        entries: [
          { id: "log-1", loggedAt: "2026-11-30T21:00:00.000Z", watchedOn: "2026-11-30", rating: 5, text: "", howWatched: "cinema", watchedWith: "Sam", onlyMe: true, tags: ["late show"] },
        ],
      },
    ],
    diary: [{ title: "A Quiet Orbit", year: 2019, watchedOn: "2026-11-30", rewatch: false, rating: 5 }],
    warnings: [],
    wanted: [],
    lists: [],
  },
  about: ["This is a download."],
  extras: {
    wantToWatch: [savedFilm],
    lists: [
      {
        id: "list-1",
        name: "Winter",
        description: "",
        ranked: false,
        createdAt: "2026-12-01T10:00:00.000Z",
        updatedAt: "2026-12-01T10:00:00.000Z",
        entries: [{ film: { filmId: "tmdb-101", title: "Nine Pears", inCatalogue: false, tmdbId: 101 }, note: "", addedAt: "2026-12-01T10:00:00.000Z" }],
      },
    ],
  },
};

/** The text for a file, which must be one that can be held. */
function written(file: ChosenFile, now = NOW): string {
  const held = heldText(file, now);
  if (!held.ok) throw new Error(`could not be held: ${held.reason}`);
  return held.text;
}

/** Held text with one part of it changed, as someone meddling with the browser's storage could. */
function meddled(file: ChosenFile, change: (held: { version: number; heldAt: number; file: ChosenFile }) => void): string {
  const held = JSON.parse(written(file));
  change(held);
  return JSON.stringify(held);
}

describe("isTooBigToHold", () => {
  it("allows up to the limit and nothing past it", () => {
    expect(isTooBigToHold(IMPORT_HELD_MAX_BYTES)).toBe(false);
    expect(isTooBigToHold(IMPORT_HELD_MAX_BYTES + 1)).toBe(true);
  });
});

describe("isHeldExpired", () => {
  it("keeps a copy up to the time limit", () => {
    expect(isHeldExpired(NOW, NOW)).toBe(false);
    expect(isHeldExpired(NOW - IMPORT_HELD_MAX_AGE_MS, NOW)).toBe(false);
  });

  it("drops a copy older than the limit", () => {
    expect(isHeldExpired(NOW - IMPORT_HELD_MAX_AGE_MS - 1, NOW)).toBe(true);
  });

  it("drops a copy that says it is from the future", () => {
    expect(isHeldExpired(NOW + 1, NOW)).toBe(true);
  });
});

describe("heldText and readHeld", () => {
  it("gives back each kind of file just as it was read", () => {
    for (const file of [export_, ratings, download]) {
      expect(readHeld(written(file), NOW)).toEqual(file);
    }
  });

  it("reads a copy back until the time limit, and not after", () => {
    const text = written(export_);
    expect(readHeld(text, NOW + IMPORT_HELD_MAX_AGE_MS)).toEqual(export_);
    expect(readHeld(text, NOW + IMPORT_HELD_MAX_AGE_MS + 1)).toBeNull();
  });

  it("refuses to hold a file that comes to more than the size limit", () => {
    const long = "x".repeat(IMPORT_HELD_MAX_BYTES);
    const big: ChosenFile = { ...export_, whole: { ...export_.whole, films: [{ title: "Halogen", year: 2022, rating: null, review: long }] } };
    expect(heldText(big, NOW)).toEqual({ ok: false, reason: "too-big" });
  });

  it("counts the size in bytes, so words outside plain English weigh what they take up", () => {
    // Each of these letters is two bytes, so half the limit in letters is already the limit in bytes.
    const long = "é".repeat(IMPORT_HELD_MAX_BYTES / 2);
    const big: ChosenFile = { ...export_, whole: { ...export_.whole, films: [{ title: "Halogen", year: 2022, rating: null, review: long }] } };
    expect(heldText(big, NOW)).toEqual({ ok: false, reason: "too-big" });
  });

  it("refuses to hold a file that would not read back", () => {
    const odd: ChosenFile = { ...export_, whole: { ...export_.whole, films: [{ title: "Halogen", year: 2022, rating: 4.3, review: null }] } };
    expect(heldText(odd, NOW)).toEqual({ ok: false, reason: "unreadable" });
  });

  it("gives nothing when nothing is held", () => {
    expect(readHeld(null, NOW)).toBeNull();
    expect(readHeld(undefined, NOW)).toBeNull();
  });

  it("gives nothing for anything that is not what we wrote", () => {
    for (const text of ["", "not json", "null", "[]", "{}", '{"version":2,"heldAt":0}', 12, { version: 2 }]) {
      expect(readHeld(text, NOW)).toBeNull();
    }
  });

  it("gives nothing for text over the size limit, without reading it", () => {
    expect(readHeld(" ".repeat(IMPORT_HELD_MAX_BYTES + 1), NOW)).toBeNull();
  });

  it("gives nothing for a copy from another version", () => {
    expect(readHeld(meddled(export_, (held) => void (held.version += 1)), NOW)).toBeNull();
  });

  it("gives nothing when any part has been changed into something it cannot be", () => {
    const changes: ((file: ChosenFile) => void)[] = [
      (file) => void ((file.kind as string) = "other"),
      (file) => void (file.whole.films[0].rating = 11),
      (file) => void (file.whole.films[0].rating = 4.3),
      (file) => void (file.whole.films[0].title = ""),
      (file) => void ((file.whole.films[0].year as unknown) = "2019"),
      (file) => void ((file.whole.films[0].review as unknown) = { html: "<b>" }),
      (file) => void (file.whole.diary[0].watchedOn = "last week"),
      (file) => void ((file.whole.wanted as unknown) = "all of them"),
      (file) => void ((file.whole.lists[0].films as unknown) = null),
      (file) => void ((file.about as unknown) = [1]),
    ];
    for (const change of changes) {
      expect(readHeld(meddled(export_, (held) => change(held.file)), NOW)).toBeNull();
    }
  });

  it("gives nothing when an IMDb id or a known film is not the shape it must be", () => {
    expect(readHeld(meddled(ratings, (held) => void (held.file.whole.films[0].imdbId = "tt1; drop")), NOW)).toBeNull();
    expect(readHeld(meddled(download, (held) => void (held.file.whole.films[0].known = { tmdbId: -1, title: "A Quiet Orbit" })), NOW)).toBeNull();
    expect(readHeld(meddled(download, (held) => void ((held.file.whole.films[0].entries as unknown) = [{ text: "", howWatched: "on the moon" }])), NOW)).toBeNull();
  });

  it("drops anything added that a file never has", () => {
    const text = meddled(export_, (held) => {
      (held.file as Record<string, unknown>).admin = true;
      (held.file.whole.films[0] as Record<string, unknown>).tmdbId = 1;
    });
    expect(readHeld(text, NOW)).toEqual(export_);
  });

  it("checks Want to watch and lists from a download the way the browser's own stores do", () => {
    const text = meddled(download, (held) => {
      (held.file.extras?.wantToWatch as unknown[]).push({ filmId: "", title: "Not a film" });
      (held.file.extras?.lists as unknown[]).push({ id: "not a list" });
    });
    expect(readHeld(text, NOW)).toEqual(download);
  });

  it("leaves extras out when nothing in them passes", () => {
    const text = meddled(download, (held) => {
      held.file.extras = { wantToWatch: [{ title: "Not a film" }], lists: [] } as unknown as ChosenFile["extras"];
    });
    const read = readHeld(text, NOW);
    expect(read).not.toBeNull();
    expect(read?.extras).toBeUndefined();
  });
});
