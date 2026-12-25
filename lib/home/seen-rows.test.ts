import { describe, expect, it } from "vitest";
import { SEEN_RELATED_MIN_FILMS, SEEN_RELATED_ROW_SIZE, SEEN_ROW_MIN_FILMS, SEEN_ROW_SIZE } from "@/lib/config";
import type { ListedFilm } from "@/lib/films/types";
import { decadeHeading, layOutRows, relatedRow, seenKey, withRowAfter, type RowToFill } from "./seen-rows";

// Every film here is made up.
const film = (tmdbId: number, year = 1990): ListedFilm => ({ id: `tmdb-${tmdbId}`, tmdbId, title: `Film ${tmdbId}`, year, director: "", accent: "#888888" });
const films = (from: number, count: number) => Array.from({ length: count }, (_, index) => film(from + index));
const row = (id: string, list: ListedFilm[], more: Partial<RowToFill> = {}): RowToFill => ({ id, heading: id, films: list, ...more });
const ids = (list: ListedFilm[]) => list.map((one) => one.tmdbId);
const none = new Set<string>();

describe("layOutRows", () => {
  it("keeps the rows and their films in the order given, and no more films than a row holds", () => {
    const rows = layOutRows([row("a", films(1, SEEN_ROW_SIZE + 5)), row("b", films(100, SEEN_ROW_MIN_FILMS))], none);
    expect(rows.map((one) => one.id)).toEqual(["a", "b"]);
    expect(ids(rows[0].films)).toEqual(ids(films(1, SEEN_ROW_SIZE)));
    expect(rows[1].films).toHaveLength(SEEN_ROW_MIN_FILMS);
  });

  it("leaves out every film the person has logged, and fills the row from the films behind", () => {
    const logged = new Set([seenKey(film(1)), seenKey(film(3))]);
    const [only] = layOutRows([row("a", films(1, SEEN_ROW_SIZE + 2))], logged);
    expect(ids(only.films)).not.toContain(1);
    expect(ids(only.films)).not.toContain(3);
    expect(only.films).toHaveLength(SEEN_ROW_SIZE);
    expect(ids(only.films).at(-1)).toBe(SEEN_ROW_SIZE + 2);
  });

  it("knows a logged film by its TMDB id, however the log names it", () => {
    const logged = new Set([seenKey({ id: "a-quiet-orbit", tmdbId: 2 })]);
    const [only] = layOutRows([row("a", films(1, SEEN_ROW_MIN_FILMS + 1))], logged);
    expect(ids(only.films)).not.toContain(2);
  });

  it("shows a film once, in the first row that has it", () => {
    const shared = films(1, SEEN_ROW_MIN_FILMS);
    const rows = layOutRows([row("a", shared), row("b", [...shared, ...films(100, SEEN_ROW_MIN_FILMS)])], none);
    expect(ids(rows[1].films)).toEqual(ids(films(100, SEEN_ROW_MIN_FILMS)));
    // A film behind the end of a full row is still free for a row under it.
    const long = films(1, SEEN_ROW_SIZE + 1);
    const under = layOutRows([row("a", long), row("b", [long[SEEN_ROW_SIZE], ...films(200, SEEN_ROW_MIN_FILMS)])], none);
    expect(ids(under[1].films)[0]).toBe(SEEN_ROW_SIZE + 1);
  });

  it("leaves out a row with too few films, and adds nothing to fill it", () => {
    const thin = films(1, SEEN_ROW_MIN_FILMS);
    expect(layOutRows([row("a", thin.slice(1))], none)).toEqual([]);
    // Too few once the logged film is gone.
    expect(layOutRows([row("a", thin)], new Set([seenKey(thin[0])]))).toEqual([]);
    // Too few once the films of the row above are gone.
    expect(layOutRows([row("a", thin), row("b", [...thin, film(50)])], none).map((one) => one.id)).toEqual(["a"]);
  });

  it("lets a related row repeat a film, and takes none from the rows under it", () => {
    const shared = films(1, SEEN_ROW_MIN_FILMS);
    const rows = layOutRows([row("by-7", shared, { related: true }), row("a", shared), row("by-9", shared, { related: true })], none);
    expect(rows.map((one) => one.id)).toEqual(["by-7", "a", "by-9"]);
    for (const one of rows) expect(ids(one.films)).toEqual(ids(shared));
  });

  it("holds a related row to its own size, and to its own least", () => {
    const [long] = layOutRows([row("by-7", films(1, SEEN_RELATED_ROW_SIZE + 4), { related: true })], none);
    expect(long.films).toHaveLength(SEEN_RELATED_ROW_SIZE);
    expect(layOutRows([row("by-7", films(1, SEEN_RELATED_MIN_FILMS), { related: true })], none)).toHaveLength(1);
    expect(layOutRows([row("by-7", films(1, SEEN_RELATED_MIN_FILMS - 1), { related: true })], none)).toEqual([]);
  });

  it("never shows the same row or the same film in a row twice", () => {
    const list = films(1, SEEN_ROW_MIN_FILMS);
    const rows = layOutRows([row("a", [...list, ...list]), row("a", films(100, SEEN_ROW_MIN_FILMS))], none);
    expect(rows).toHaveLength(1);
    expect(ids(rows[0].films)).toEqual(ids(list));
  });

  it("does not hand back what a row is laid out by", () => {
    const [only] = layOutRows([row("by-7", films(1, SEEN_RELATED_MIN_FILMS), { related: true })], none);
    expect(only).not.toHaveProperty("related");
  });
});

describe("relatedRow", () => {
  const rated = film(500, 1994);
  const directed = [rated, ...films(600, SEEN_RELATED_MIN_FILMS)];
  const sameYear = [...films(700, SEEN_RELATED_MIN_FILMS), rated];
  const maker = { id: 12, name: "Ines Varga" };

  it("is more by the director, without the rated film", () => {
    const made = relatedRow({ film: rated, director: maker, directed, sameYear });
    expect(made).toMatchObject({ id: "by-12", heading: "More by Ines Varga", related: true });
    expect(ids(made!.films)).toEqual(ids(films(600, SEEN_RELATED_MIN_FILMS)));
  });

  it("is more from the year when the director has too few other films, or the film has no one director", () => {
    const few = relatedRow({ film: rated, director: maker, directed: directed.slice(0, SEEN_RELATED_MIN_FILMS), sameYear });
    expect(few).toMatchObject({ id: "year-1994", heading: "Also from 1994", related: true });
    expect(ids(few!.films)).toEqual(ids(films(700, SEEN_RELATED_MIN_FILMS)));
    expect(relatedRow({ film: rated, director: null, directed, sameYear })?.id).toBe("year-1994");
  });

  it("is nothing when neither has enough films", () => {
    expect(relatedRow({ film: rated, director: maker, directed: [rated], sameYear: sameYear.slice(1) })).toBeNull();
  });
});

describe("withRowAfter", () => {
  const rows = [row("a", films(1, 6)), row("b", films(10, 6)), row("c", films(20, 6))];
  const joining = row("by-7", films(30, 6));

  it("puts the row right under the row it came from", () => {
    expect(withRowAfter(rows, joining, "b").map((one) => one.id)).toEqual(["a", "b", "by-7", "c"]);
    expect(withRowAfter(rows, joining, "c").map((one) => one.id)).toEqual(["a", "b", "c", "by-7"]);
  });

  it("puts it first when it came from no row on the page", () => {
    expect(withRowAfter(rows, joining, null).map((one) => one.id)).toEqual(["by-7", "a", "b", "c"]);
    expect(withRowAfter(rows, joining, "gone").map((one) => one.id)).toEqual(["by-7", "a", "b", "c"]);
  });

  it("changes nothing when the page has the row already", () => {
    const once = withRowAfter(rows, joining, "a");
    expect(withRowAfter(once, joining, "c")).toBe(once);
  });
});

describe("decadeHeading", () => {
  it("names the decade", () => {
    expect(decadeHeading(1990)).toBe("The 1990s");
  });
});
