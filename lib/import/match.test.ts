import { describe, expect, it, vi } from "vitest";
import { findMatch, pickMatch, sameTitle, titleKey, toMatchedFilm, type FilmSearch, type TmdbCandidate } from "./match";

// Every film here is made up.
const candidate = (tmdbId: number, title: string, year: number | null, originalTitle = ""): TmdbCandidate => ({
  tmdbId,
  title,
  originalTitle,
  year,
});

describe("titleKey and sameTitle", () => {
  it("sets aside case, accents and punctuation", () => {
    expect(sameTitle("Amélie's Orbit: Part II", "amelies orbit part ii")).toBe(true);
    expect(sameTitle("Salt & Vinegar", "Salt and Vinegar")).toBe(true);
  });

  it("sets aside a leading article", () => {
    expect(sameTitle("The Quiet Orbit", "Quiet Orbit")).toBe(true);
    expect(sameTitle("A Quiet Orbit", "The Quiet Orbit")).toBe(true);
    expect(titleKey("The")).toBe("the");
  });

  it("tells different titles apart", () => {
    expect(sameTitle("Halogen", "Halogen II")).toBe(false);
    expect(sameTitle("Halogen", "Hallogen")).toBe(false);
  });

  it("never calls two empty titles the same", () => {
    expect(sameTitle("", "")).toBe(false);
    expect(sameTitle("!!!", "???")).toBe(false);
  });
});

describe("pickMatch", () => {
  it("picks the film with the same title and year", () => {
    const films = [candidate(1, "Halogen II", 2022), candidate(2, "Halogen", 2022)];
    expect(pickMatch({ title: "Halogen", year: 2022 }, films)?.tmdbId).toBe(2);
  });

  it("accepts a year that is off by one, either way", () => {
    expect(pickMatch({ title: "Halogen", year: 2022 }, [candidate(2, "Halogen", 2023)])?.tmdbId).toBe(2);
    expect(pickMatch({ title: "Halogen", year: 2022 }, [candidate(2, "Halogen", 2021)])?.tmdbId).toBe(2);
  });

  it("refuses a year that is off by two", () => {
    expect(pickMatch({ title: "Halogen", year: 2022 }, [candidate(2, "Halogen", 2024)])).toBeNull();
    expect(pickMatch({ title: "Halogen", year: 2022 }, [candidate(2, "Halogen", 2020)])).toBeNull();
  });

  it("prefers the exact year to one that is off by one, whatever the order", () => {
    const films = [candidate(1, "Halogen", 2021), candidate(2, "Halogen", 2022), candidate(3, "Halogen", 2023)];
    expect(pickMatch({ title: "Halogen", year: 2022 }, films)?.tmdbId).toBe(2);
  });

  it("takes the one TMDB listed first when two are equally close", () => {
    const films = [candidate(3, "Halogen", 2023), candidate(1, "Halogen", 2021)];
    expect(pickMatch({ title: "Halogen", year: 2022 }, films)?.tmdbId).toBe(3);
  });

  it("matches on the title in the film's own language", () => {
    const films = [candidate(7, "Nine Pears", 2015, "Neuf poires")];
    expect(pickMatch({ title: "Neuf Poires", year: 2015 }, films)?.tmdbId).toBe(7);
  });

  it("refuses a film with the right year and a different title", () => {
    expect(pickMatch({ title: "Halogen", year: 2022 }, [candidate(1, "Halogen Nights", 2022)])).toBeNull();
  });

  it("refuses a candidate with no year when the export has one", () => {
    expect(pickMatch({ title: "Halogen", year: 2022 }, [candidate(1, "Halogen", null)])).toBeNull();
  });

  it("takes the first film with the same title when the export has no year", () => {
    const films = [candidate(1, "Halogen Nights", 2001), candidate(2, "Halogen", 1988), candidate(3, "Halogen", 2022)];
    expect(pickMatch({ title: "Halogen", year: null }, films)?.tmdbId).toBe(2);
  });

  it("finds nothing among no candidates", () => {
    expect(pickMatch({ title: "Halogen", year: 2022 }, [])).toBeNull();
  });
});

describe("toMatchedFilm", () => {
  it("leaves out what is not known", () => {
    expect(toMatchedFilm(candidate(2, "Halogen", null))).toEqual({ tmdbId: 2, title: "Halogen" });
  });

  it("keeps the year and the poster", () => {
    const film = { ...candidate(2, "Halogen", 2022), poster: "https://image.tmdb.org/t/p/w500/h.jpg" };
    expect(toMatchedFilm(film)).toEqual({ tmdbId: 2, title: "Halogen", year: 2022, poster: "https://image.tmdb.org/t/p/w500/h.jpg" });
  });
});

describe("findMatch", () => {
  it("searches with the year and stops at the first match", async () => {
    const search = vi.fn<FilmSearch>(async () => [candidate(2, "Halogen", 2022)]);
    expect(await findMatch({ title: "Halogen", year: 2022 }, search)).toEqual({
      status: "matched",
      film: { tmdbId: 2, title: "Halogen", year: 2022 },
    });
    expect(search.mock.calls).toEqual([["Halogen", 2022]]);
  });

  it("searches again without the year when the first search has no match", async () => {
    const search = vi.fn<FilmSearch>(async (_title, year) => (year === null ? [candidate(2, "Halogen", 2023)] : []));
    expect(await findMatch({ title: "Halogen", year: 2022 }, search)).toMatchObject({ status: "matched", film: { tmdbId: 2 } });
    expect(search.mock.calls).toEqual([
      ["Halogen", 2022],
      ["Halogen", null],
    ]);
  });

  it("searches once for a film with no year", async () => {
    const search = vi.fn<FilmSearch>(async () => []);
    expect(await findMatch({ title: "Halogen", year: null }, search)).toEqual({ status: "unmatched" });
    expect(search).toHaveBeenCalledTimes(1);
  });

  it("is unmatched when neither search has the film", async () => {
    const search = vi.fn<FilmSearch>(async () => [candidate(9, "Halogen Nights", 2022)]);
    expect(await findMatch({ title: "Halogen", year: 2022 }, search)).toEqual({ status: "unmatched" });
  });

  it("is failed, not unmatched, when a search fails", async () => {
    const search = vi.fn<FilmSearch>(async () => null);
    expect(await findMatch({ title: "Halogen", year: 2022 }, search)).toEqual({ status: "failed" });
    expect(search).toHaveBeenCalledTimes(1);
  });
});
