import { afterEach, describe, expect, it, vi } from "vitest";
import { FILM_CAST_SHOWN, FILM_CREW_PER_ROLE } from "@/lib/config";
import { crewWith, fetchTmdbFilm, languageName, tmdbImageUrl, toTmdbFilm } from "./client";

// A TMDB film answer, cut down to the parts we read. The film is made up.
const answer = {
  id: 101,
  title: "A Quiet Orbit",
  release_date: "2019-03-08",
  runtime: 164,
  overview: "The last engineer on a repair station keeps answering calls.",
  genres: [
    { id: 878, name: "Science Fiction" },
    { id: 18, name: "Drama" },
  ],
  poster_path: "/poster.jpg",
  backdrop_path: "/backdrop.jpg",
  credits: {
    crew: [
      { job: "Producer", name: "Someone Else" },
      { job: "Director", name: "Ines Valdarno" },
    ],
  },
};

afterEach(() => vi.unstubAllGlobals());

describe("toTmdbFilm", () => {
  it("picks out the title, year, runtime, first genre, synopsis, director, and image paths", () => {
    expect(toTmdbFilm(answer)).toEqual({
      tmdbId: 101,
      title: "A Quiet Orbit",
      year: 2019,
      runtime: 164,
      genre: "Science Fiction",
      synopsis: "The last engineer on a repair station keeps answering calls.",
      director: "Ines Valdarno",
      posterPath: "/poster.jpg",
      backdropPath: "/backdrop.jpg",
      details: {
        cinematography: [],
        editing: [],
        music: [],
        writing: [],
        cast: [],
        countries: [],
        language: "",
        originalTitle: "",
      },
    });
  });

  it("joins two directors", () => {
    const crew = [
      { job: "Director", name: "Ann" },
      { job: "Director", name: "Bo" },
    ];
    expect(toTmdbFilm({ ...answer, credits: { crew } }).director).toBe("Ann and Bo");
  });

  it("copes with a film that has no images, runtime, genre, or director", () => {
    const bare = { ...answer, runtime: null, genres: [], poster_path: null, backdrop_path: null, credits: { crew: [] } };
    expect(toTmdbFilm(bare)).toMatchObject({ runtime: 0, genre: "", director: "", posterPath: null, backdropPath: null });
  });

  it("throws when the answer is not a film", () => {
    expect(() => toTmdbFilm({ success: false, status_message: "Invalid id" })).toThrow();
    expect(() => toTmdbFilm({ ...answer, release_date: "" })).toThrow();
  });
});

// Enough made-up people to go past any cap: "Person 1", "Person 2", ...
function people(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `Person ${index + 1}`);
}

describe("toTmdbFilm details", () => {
  const detailsOf = (extra: object) => toTmdbFilm({ ...answer, ...extra }).details;

  it("picks the crew for each role by their job", () => {
    const crew = [
      { job: "Director", name: "Ines Valdarno" },
      { job: "Director of Photography", name: "Ann Lens" },
      { job: "Second Unit Director of Photography", name: "Not Her" },
      { job: "Editor", name: "Bo Cutter" },
      { job: "Assistant Editor", name: "Not Him" },
      { job: "Original Music Composer", name: "Cy Note" },
      { job: "Screenplay", name: "Ed Page" },
    ];
    expect(detailsOf({ credits: { crew } })).toMatchObject({
      cinematography: ["Ann Lens"],
      editing: ["Bo Cutter"],
      music: ["Cy Note"],
      writing: ["Ed Page"],
    });
  });

  it("lists screenplay writers before story writers, and a person who did both only once", () => {
    const crew = [
      { job: "Story", name: "Flo Idea" },
      { job: "Story", name: "Ed Page" },
      { job: "Writer", name: "Gus Draft" },
      { job: "Screenplay", name: "Ed Page" },
    ];
    expect(detailsOf({ credits: { crew } }).writing).toEqual(["Ed Page", "Gus Draft", "Flo Idea"]);
  });

  it("uses a plain Music credit only when no composer is credited", () => {
    const music = { job: "Music", name: "Old Score" };
    const composer = { job: "Original Music Composer", name: "Cy Note" };
    expect(detailsOf({ credits: { crew: [music] } }).music).toEqual(["Old Score"]);
    expect(detailsOf({ credits: { crew: [music, composer] } }).music).toEqual(["Cy Note"]);
  });

  it("keeps no more names per role than the cap", () => {
    const crew = people(FILM_CREW_PER_ROLE + 2).map((name) => ({ job: "Editor", name }));
    expect(detailsOf({ credits: { crew } }).editing).toEqual(people(FILM_CREW_PER_ROLE));
  });

  it("takes the top-billed cast by billing order, up to the cap", () => {
    const names = people(FILM_CAST_SHOWN + 2);
    // Last billed first, to show the order number decides and not the position in the list.
    const cast = names.map((name, order) => ({ name, order })).reverse();
    expect(detailsOf({ credits: { crew: [], cast } }).cast).toEqual(people(FILM_CAST_SHOWN));
  });

  it("gives the countries by name and the language as an English name", () => {
    const from = {
      production_countries: [
        { iso_3166_1: "FR", name: "France" },
        { iso_3166_1: "BE", name: "Belgium" },
      ],
      original_language: "fr",
    };
    expect(detailsOf(from)).toMatchObject({ countries: ["France", "Belgium"], language: "French" });
  });

  it("keeps the original title only when it differs from the title we show", () => {
    expect(detailsOf({ original_title: "Une orbite tranquille" }).originalTitle).toBe("Une orbite tranquille");
    expect(detailsOf({ original_title: "A Quiet Orbit" }).originalTitle).toBe("");
  });

  it("leaves everything empty when TMDB sends none of it", () => {
    expect(detailsOf({})).toEqual({
      cinematography: [],
      editing: [],
      music: [],
      writing: [],
      cast: [],
      countries: [],
      language: "",
      originalTitle: "",
    });
  });
});

describe("crewWith", () => {
  it("matches the whole job name, not part of it", () => {
    const crew = [
      { job: "Sound Effects Editor", name: "Not Them" },
      { job: "Editor", name: "Bo Cutter" },
    ];
    expect(crewWith(crew, ["Editor"])).toEqual(["Bo Cutter"]);
  });
});

describe("languageName", () => {
  it("turns a language code into its English name", () => {
    expect(languageName("ja")).toBe("Japanese");
    expect(languageName("en")).toBe("English");
  });

  it("gives nothing for a code that is not a language", () => {
    // "xx" is what TMDB sends for a film with no language.
    expect(languageName("xx")).toBe("");
    expect(languageName("")).toBe("");
  });
});

describe("tmdbImageUrl", () => {
  it("builds the image address from a size and a path", () => {
    expect(tmdbImageUrl("/poster.jpg", "w500")).toBe("https://image.tmdb.org/t/p/w500/poster.jpg");
  });
});

describe("fetchTmdbFilm", () => {
  it("asks TMDB for the film with its credits, sending the token as a header", async () => {
    const fetchMock = vi.fn(async () => Response.json(answer));
    vi.stubGlobal("fetch", fetchMock);

    const film = await fetchTmdbFilm(101, "test-token");

    expect(film.title).toBe("A Quiet Orbit");
    const [url, options] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.themoviedb.org/3/movie/101?append_to_response=credits");
    expect(options.headers).toMatchObject({ Authorization: "Bearer test-token" });
  });

  it("throws a clear error when TMDB says no", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));
    await expect(fetchTmdbFilm(101, "bad-token")).rejects.toThrow("TMDB answered 401 for film 101");
  });
});
