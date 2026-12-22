import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchTmdbFilm, tmdbImageUrl, toTmdbFilm } from "./client";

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
