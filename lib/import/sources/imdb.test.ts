import { describe, expect, it } from "vitest";
import { ImportError } from "@/lib/letterboxd/parse";
import { isFilmTitleType, isImdbTable, readImdbRatings } from "./imdb";
import { readTable } from "./table";

// Every row here is made up: the ids, titles and ratings belong to no real film and no real person.
const HEADER =
  "Const,Your Rating,Date Rated,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors";

const file = (...rows: string[]) => readTable([HEADER, ...rows].join("\n"));

const ORBIT = 'tt9000001,8,2026-01-04,Orbit,Orbit,https://example.test/tt9000001/,Movie,7.1,104,2019,"Drama, Sci-Fi",1200,2019-05-02,Ada Verne';
const SERIES = "tt9000002,9,2026-01-05,The Long Winter,The Long Winter,https://example.test/tt9000002/,TV Series,8.0,50,2021,Drama,900,2021-01-01,";

describe("isFilmTitleType", () => {
  it("counts films, television films, shorts and video films, in either spelling", () => {
    for (const type of ["Movie", "movie", "TV Movie", "tvMovie", "Short", "TV Short", "Video"]) expect(isFilmTitleType(type)).toBe(true);
  });

  it("leaves out series, episodes, specials, games and anything unknown", () => {
    for (const type of ["TV Series", "tvSeries", "TV Mini Series", "tvEpisode", "TV Special", "Video Game", "Podcast Series", "", "Opera"]) {
      expect(isFilmTitleType(type)).toBe(false);
    }
  });
});

describe("isImdbTable", () => {
  it("knows the file by its id and type columns", () => {
    expect(isImdbTable(file(ORBIT))).toBe(true);
    expect(isImdbTable(readTable("Title,Year,Rating\nOrbit,2019,4"))).toBe(false);
  });
});

describe("readImdbRatings", () => {
  it("reads a film with its id, its year and its rating halved", () => {
    const read = readImdbRatings(file(ORBIT));
    expect(read.kind).toBe("imdb");
    expect(read.parsed.films).toEqual([{ title: "Orbit", year: 2019, rating: 4, review: null, imdbId: "tt9000001" }]);
    expect(read.parsed.diary).toEqual([]);
    expect(read.about[0]).toMatch(/IMDb/);
  });

  it("leaves out what is not a film, and says how many", () => {
    const read = readImdbRatings(file(ORBIT, SERIES));
    expect(read.parsed.films).toHaveLength(1);
    expect(read.about[1]).toMatch(/^1 row is a series/);
  });

  it("reads the older file without an Original Title column, and the older type names", () => {
    const old = readTable(
      [
        "Const,Your Rating,Date Rated,Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors",
        "tt9000003,1,2019-02-02,Low Tide,https://example.test/tt9000003/,movie,5.0,90,2001,Drama,50,2001-03-03,Bo Reed",
        "tt9000004,6,2019-02-03,Pilot,https://example.test/tt9000004/,tvEpisode,5.0,40,2001,Drama,50,2001-03-03,",
      ].join("\n"),
    );
    const read = readImdbRatings(old);
    expect(read.parsed.films).toEqual([{ title: "Low Tide", year: 2001, rating: 0.5, review: null, imdbId: "tt9000003" }]);
  });

  it("keeps a film with no rating or no usable id, and reads one film once", () => {
    const unrated = "tt9000005,,2026-01-06,Quiet Hours,Quiet Hours,,Movie,,,2020,,,,";
    const noId = "nonsense,7,2026-01-06,Paper Boats,Paper Boats,,Movie,,,2018,,,,";
    const read = readImdbRatings(file(ORBIT, ORBIT, unrated, noId));
    expect(read.parsed.films.map((film) => [film.title, film.rating, film.imdbId])).toEqual([
      ["Orbit", 4, "tt9000001"],
      ["Quiet Hours", null, "tt9000005"],
      ["Paper Boats", 3.5, undefined],
    ]);
    expect(read.parsed.warnings).toEqual(["1 film has no IMDb id, so it is looked up by its title."]);
  });

  it("refuses a file with nothing but series", () => {
    expect(() => readImdbRatings(file(SERIES))).toThrow(ImportError);
    expect(() => readImdbRatings(file(SERIES))).toThrow(/only series and episodes/);
  });

  it("refuses a list, which can hold films not watched", () => {
    const list = readTable(
      "Position,Const,Created,Modified,Description,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors,Your Rating,Date Rated\n1,tt9000001,2026-01-01,2026-01-01,,Orbit,Orbit,,Movie,,,2019,,,,,,",
    );
    expect(isImdbTable(list)).toBe(true);
    expect(() => readImdbRatings(list)).toThrow(/a list from IMDb/);
  });
});
