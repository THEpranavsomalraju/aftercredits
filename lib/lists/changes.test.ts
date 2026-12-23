import { describe, expect, it } from "vitest";
import { filmsToSend, listChangesBetween, nothingChanged, withoutUnkeepableFilms } from "./changes";
import type { FilmList, ListEntry } from "./model";

const NOW = "2026-12-22T10:00:00.000Z";
const LATER = "2026-12-23T10:00:00.000Z";
const NOIR = "3f0e7a52-6f1c-4a0e-9a53-0d6c1f4b7a01";
const HEIST = "3f0e7a52-6f1c-4a0e-9a53-0d6c1f4b7a02";

const entry = (tmdbId: number, note = ""): ListEntry => ({
  film: { filmId: `tmdb-${tmdbId}`, title: `Film ${tmdbId}`, inCatalogue: true, tmdbId },
  note,
  addedAt: NOW,
});
const list = (id: string, entries: ListEntry[] = [], more: Partial<FilmList> = {}): FilmList => ({
  id,
  name: "Noir",
  description: "",
  ranked: false,
  createdAt: NOW,
  updatedAt: NOW,
  entries,
  ...more,
});

describe("listChangesBetween", () => {
  it("finds nothing between the very same lists, and between two that say the same", () => {
    const lists = [list(NOIR, [entry(1), entry(2)])];
    expect(nothingChanged(listChangesBetween(lists, lists))).toBe(true);
    // The rows a server answers with are new objects, with its own `updatedAt` and film details.
    const fromServer = [list(NOIR, [{ ...entry(1), addedAt: LATER }, entry(2)], { updatedAt: LATER })];
    expect(nothingChanged(listChangesBetween(lists, fromServer))).toBe(true);
  });

  it("finds a list that was made, with its films, and one that is gone", () => {
    const made = list(HEIST, [entry(7)]);
    expect(listChangesBetween([list(NOIR)], [made])).toEqual({ made: [made], removed: [NOIR], changed: [] });
  });

  it("sends only the details that differ", () => {
    const before = [list(NOIR, [entry(1)])];
    const after = [list(NOIR, before[0].entries, { name: "Night films", ranked: true })];
    expect(listChangesBetween(before, after).changed).toEqual([{ id: NOIR, details: { name: "Night films", ranked: true }, films: null }]);
  });

  it("sends every film, in order, when one was added, removed, moved or given a note", () => {
    const before = [list(NOIR, [entry(1), entry(2)])];
    const films = (after: ListEntry[]) => listChangesBetween(before, [list(NOIR, after)]).changed[0]?.films?.map((film) => [film.tmdbId, film.note]);
    expect(films([entry(1), entry(2), entry(3)])).toEqual([[1, ""], [2, ""], [3, ""]]);
    expect(films([entry(2)])).toEqual([[2, ""]]);
    expect(films([entry(2), entry(1)])).toEqual([[2, ""], [1, ""]]);
    expect(films([entry(1), entry(2, "The ending")])).toEqual([[1, ""], [2, "The ending"]]);
    expect(films([])).toEqual([]);
  });

  it("matches a list by its id whatever its case, as the account writes ids in lower case", () => {
    const changes = listChangesBetween([list(NOIR, [entry(1)])], [list(NOIR.toUpperCase(), [entry(1)])]);
    expect(nothingChanged(changes)).toBe(true);
  });
});

describe("films an account cannot keep", () => {
  const madeUp: ListEntry = { film: { filmId: "orbit", title: "Orbit", inCatalogue: true }, note: "", addedAt: NOW };

  it("leaves a film with no TMDB id out of what is sent, and a film named twice is sent once", () => {
    expect(filmsToSend(list(NOIR, [entry(1), madeUp, entry(1), entry(2)])).map((film) => film.tmdbId)).toEqual([1, 2]);
  });

  it("takes those films out of the lists and counts them, and hands back the very same lists when there are none", () => {
    const fine = [list(NOIR, [entry(1)])];
    expect(withoutUnkeepableFilms(fine).lists).toBe(fine);
    const { lists, leftOut } = withoutUnkeepableFilms([list(NOIR, [entry(1), madeUp]), fine[0]]);
    expect(leftOut).toBe(1);
    expect(lists[0].entries).toEqual([entry(1)]);
    expect(lists[1]).toBe(fine[0]);
  });
});
