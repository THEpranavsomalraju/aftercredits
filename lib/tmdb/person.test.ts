import { afterEach, describe, expect, it, vi } from "vitest";
import { CREW_FILMS_SHOWN } from "@/lib/config";
import { fetchTmdbPerson, filmsActedIn, filmsInRole, toTmdbPerson, upcomingInRole } from "./person";

const today = "2020-06-15";

// One line of a TMDB person's film list, cut down to the parts we read. The films are made up.
function credit(id: number, job: string, release_date = "2001-01-01") {
  return { id, title: `Film ${id}`, job, release_date, poster_path: `/poster-${id}.jpg` };
}

const idsOf = (films: { tmdbId: number }[]) => films.map((film) => film.tmdbId);

afterEach(() => vi.unstubAllGlobals());

describe("filmsInRole", () => {
  it("keeps only the films with one of the role's jobs, matching the whole job name", () => {
    const credits = [
      credit(1, "Director of Photography"),
      credit(2, "Second Unit Director of Photography"),
      credit(3, "Director"),
      credit(4, "Camera Operator"),
    ];
    expect(idsOf(filmsInRole(credits, "cinematography", today))).toEqual([1]);
    expect(idsOf(filmsInRole(credits, "director", today))).toEqual([3]);
    expect(filmsInRole(credits, "editing", today)).toEqual([]);
  });

  it("counts every kind of writing and music credit the film page shows", () => {
    const credits = [
      credit(1, "Screenplay", "2003-01-01"),
      credit(2, "Writer", "2002-01-01"),
      credit(3, "Story", "2001-01-01"),
      credit(4, "Original Music Composer", "2003-01-01"),
      credit(5, "Music", "2002-01-01"),
    ];
    expect(idsOf(filmsInRole(credits, "writing", today))).toEqual([1, 2, 3]);
    expect(idsOf(filmsInRole(credits, "music", today))).toEqual([4, 5]);
  });

  it("puts the newest film first", () => {
    const credits = [
      credit(1, "Editor", "1994-10-14"),
      credit(2, "Editor", "2017-10-06"),
      credit(3, "Editor", "2017-02-01"),
    ];
    expect(idsOf(filmsInRole(credits, "editing", today))).toEqual([2, 3, 1]);
  });

  it("lists a film once when the person has two of the role's jobs on it", () => {
    const credits = [credit(1, "Screenplay"), credit(1, "Story"), credit(2, "Screenplay", "1999-01-01")];
    expect(idsOf(filmsInRole(credits, "writing", today))).toEqual([1, 2]);
  });

  it("leaves out a film that is not released yet, or has no date", () => {
    const credits = [
      credit(1, "Editor", "2020-06-15"),
      credit(2, "Editor", "2020-06-16"),
      credit(3, "Editor", ""),
      // TMDB sometimes sends no release_date at all.
      { id: 4, title: "Film 4", job: "Editor", poster_path: null },
    ];
    expect(idsOf(filmsInRole(credits, "editing", today))).toEqual([1]);
  });

  it("gives each film its title, year, and poster path", () => {
    const noPoster = { ...credit(2, "Editor", "1990-01-01"), poster_path: null };
    expect(filmsInRole([credit(1, "Editor", "1994-10-14"), noPoster], "editing", today)).toEqual([
      { tmdbId: 1, title: "Film 1", year: 1994, posterPath: "/poster-1.jpg" },
      { tmdbId: 2, title: "Film 2", year: 1990, posterPath: null },
    ]);
  });
});

describe("upcomingInRole", () => {
  it("keeps the films that are not out yet, soonest first, with the undated ones last", () => {
    const credits = [
      credit(1, "Director", "2020-06-15"),
      credit(2, "Director", ""),
      credit(3, "Director", "2022-03-01"),
      credit(4, "Director", "2020-06-16"),
      credit(5, "Editor", "2021-01-01"),
    ];
    expect(upcomingInRole(credits, "director", today)).toEqual([
      { tmdbId: 4, title: "Film 4", releaseDate: "2020-06-16", posterPath: "/poster-4.jpg" },
      { tmdbId: 3, title: "Film 3", releaseDate: "2022-03-01", posterPath: "/poster-3.jpg" },
      { tmdbId: 2, title: "Film 2", releaseDate: null, posterPath: "/poster-2.jpg" },
    ]);
  });

  it("lists a film once when the person has two of the role's jobs on it", () => {
    const credits = [credit(1, "Screenplay", "2030-01-01"), credit(1, "Story", "2030-01-01")];
    expect(idsOf(upcomingInRole(credits, "writing", today))).toEqual([1]);
  });
});

// One line of the films a TMDB person acted in. "votes" is how many people rated the film there.
function part(id: number, votes: number, character = "Somebody", release_date = "2001-01-01") {
  return { id, title: `Film ${id}`, character, release_date, poster_path: `/poster-${id}.jpg`, vote_count: votes };
}

describe("filmsActedIn", () => {
  it("puts the best known film first, and the newer of two as well known as each other", () => {
    const cast = [part(1, 50), part(2, 9000), part(3, 400, "Somebody", "1990-01-01"), part(4, 400, "Somebody", "2010-01-01")];
    expect(idsOf(filmsActedIn(cast, today))).toEqual([2, 4, 3, 1]);
  });

  it("lists a film once when the person plays two parts in it", () => {
    expect(idsOf(filmsActedIn([part(1, 10, "The Twin"), part(1, 10, "The Other Twin")], today))).toEqual([1]);
  });

  it("leaves out the films the person appears in as themselves", () => {
    const cast = [
      part(1, 10, "Self"),
      part(2, 10, "Self (archive footage)"),
      part(3, 10, "Himself"),
      part(4, 10, "Herself - Host"),
      part(5, 10, "Selfridge"),
      part(6, 10, ""),
    ];
    expect(idsOf(filmsActedIn(cast, today))).toEqual([5, 6]);
  });

  it("leaves out a film that is not released yet, or has no date", () => {
    const cast = [part(1, 10, "Somebody", "2020-06-15"), part(2, 10, "Somebody", "2020-06-16"), part(3, 10, "Somebody", "")];
    expect(idsOf(filmsActedIn(cast, today))).toEqual([1]);
  });

  it("gives each film its title, year, and poster path", () => {
    expect(filmsActedIn([part(1, 10, "Somebody", "1994-10-14")], today)).toEqual([
      { tmdbId: 1, title: "Film 1", year: 1994, posterPath: "/poster-1.jpg" },
    ]);
  });
});

describe("toTmdbPerson", () => {
  it("takes the path of the person's photo, and null when TMDB has none or sends none", () => {
    const movie_credits = { crew: [] };
    expect(toTmdbPerson({ id: 151, name: "Ann Lens", profile_path: "/ann.jpg", movie_credits }, today).photoPath).toBe("/ann.jpg");
    expect(toTmdbPerson({ id: 151, name: "Ann Lens", profile_path: null, movie_credits }, today).photoPath).toBeNull();
    expect(toTmdbPerson({ id: 151, name: "Ann Lens", movie_credits }, today).photoPath).toBeNull();
  });

  it("takes when and where the person was born, when they died, and the biography", () => {
    const answer = {
      id: 151,
      name: "Ann Lens",
      birthday: "1924-04-03",
      deathday: "2004-07-01",
      place_of_birth: " Lyon, France ",
      biography: "Ann Lens was a French cinematographer.\n",
      movie_credits: { crew: [] },
    };
    expect(toTmdbPerson(answer, today)).toMatchObject({
      born: "1924-04-03",
      died: "2004-07-01",
      birthplace: "Lyon, France",
      biography: "Ann Lens was a French cinematographer.",
    });
  });

  it("reads what TMDB leaves out, sends as null, or sends in a shape we cannot use as not said", () => {
    const movie_credits = { crew: [] };
    const nothing = { born: null, died: null, birthplace: "", biography: "" };
    expect(toTmdbPerson({ id: 151, name: "Ann Lens", movie_credits }, today)).toMatchObject(nothing);
    const nulls = { birthday: null, deathday: null, place_of_birth: null, biography: null };
    expect(toTmdbPerson({ id: 151, name: "Ann Lens", ...nulls, movie_credits }, today)).toMatchObject(nothing);
    const odd = { birthday: "1924", deathday: 2004, place_of_birth: 7, biography: ["x"] };
    expect(toTmdbPerson({ id: 151, name: "Ann Lens", ...odd, movie_credits }, today)).toMatchObject(nothing);
  });

  it("drops a biography that is not in the Latin alphabet", () => {
    const answer = { id: 151, name: "Ann Lens", biography: "黒澤 明は、日本の映画監督、脚本家。", movie_credits: { crew: [] } };
    expect(toTmdbPerson(answer, today).biography).toBe("");
  });

  it("gives each job the years of its first and last film, counting the films past the cap", () => {
    const crew = Array.from({ length: CREW_FILMS_SHOWN + 5 }, (_, index) => credit(index + 1, "Editor", `${1901 + index}-01-01`));
    const cast = [part(1, 10, "Somebody", "1994-10-14")];
    const { editing, acting, director } = toTmdbPerson({ id: 151, name: "Bo Cutter", movie_credits: { crew, cast } }, today).roles;

    expect(editing.years).toEqual({ first: 1901, last: 1901 + CREW_FILMS_SHOWN + 4 });
    expect(acting.years).toEqual({ first: 1994, last: 1994 });
    expect(director).not.toHaveProperty("years");
  });

  it("lists the films the person acted in as one more job, apart from the films still to come", () => {
    const cast = [part(1, 10), part(2, 9000), part(3, 0, "Somebody", "2030-01-01"), part(4, 5000, "Self")];
    const answer = { id: 151, name: "Ann Lens", movie_credits: { crew: [credit(2, "Director")], cast } };
    const { acting, director } = toTmdbPerson(answer, today).roles;

    expect(idsOf(acting.films)).toEqual([2, 1]);
    expect(acting.total).toBe(2);
    expect(idsOf(acting.upcoming)).toEqual([3]);
    // The film she also directed is under directing too, once.
    expect(idsOf(director.films)).toEqual([2]);
  });

  it("gives a person TMDB lists no acting for no films acted in", () => {
    const { acting } = toTmdbPerson({ id: 151, name: "Bo Cutter", movie_credits: { crew: [] } }, today).roles;
    expect(acting).toEqual({ films: [], total: 0, upcoming: [] });
  });

  it("keeps only the best known films acted in up to the cap, and still counts them all", () => {
    // Film 1 has one vote, film 2 has two, and so on, so the highest ids are the best known.
    const cast = Array.from({ length: CREW_FILMS_SHOWN + 5 }, (_, index) => part(index + 1, index + 1));
    const { acting } = toTmdbPerson({ id: 151, name: "Ann Lens", movie_credits: { crew: [], cast } }, today).roles;

    expect(acting.total).toBe(CREW_FILMS_SHOWN + 5);
    expect(acting.films).toHaveLength(CREW_FILMS_SHOWN);
    expect(acting.films[0].tmdbId).toBe(CREW_FILMS_SHOWN + 5);
  });

  it("keeps a role's films that are not out yet apart from the count", () => {
    const crew = [credit(1, "Editor"), credit(2, "Editor", "2030-01-01")];
    const { editing } = toTmdbPerson({ id: 151, name: "Bo Cutter", movie_credits: { crew } }, today).roles;
    expect(editing.total).toBe(1);
    expect(idsOf(editing.upcoming)).toEqual([2]);
  });

  it("sorts the person's films into the five roles", () => {
    const answer = {
      id: 151,
      name: "Ann Lens",
      movie_credits: { crew: [credit(1, "Director of Photography"), credit(2, "Director"), credit(3, "Producer")] },
    };
    const person = toTmdbPerson(answer, today);

    expect(person).toMatchObject({ tmdbId: 151, name: "Ann Lens" });
    expect(idsOf(person.roles.cinematography.films)).toEqual([1]);
    expect(idsOf(person.roles.director.films)).toEqual([2]);
    expect(person.roles.editing).toEqual({ films: [], total: 0, upcoming: [] });
  });

  it("keeps only the newest films up to the cap, and still counts them all", () => {
    // Film 1 is from 1901, film 2 from 1902, and so on, so the highest ids are the newest.
    const crew = Array.from({ length: CREW_FILMS_SHOWN + 5 }, (_, index) =>
      credit(index + 1, "Editor", `${1901 + index}-01-01`),
    );
    const { editing } = toTmdbPerson({ id: 151, name: "Bo Cutter", movie_credits: { crew } }, today).roles;

    expect(editing.total).toBe(CREW_FILMS_SHOWN + 5);
    expect(editing.films).toHaveLength(CREW_FILMS_SHOWN);
    expect(editing.films[0].tmdbId).toBe(CREW_FILMS_SHOWN + 5);
    expect(editing.films.at(-1)?.tmdbId).toBe(6);
  });

  it("throws on an answer that is not a person", () => {
    expect(() => toTmdbPerson({ success: false, status_code: 34 }, today)).toThrow();
  });
});

describe("fetchTmdbPerson", () => {
  it("asks TMDB for the person with their films, sending the token as a header", async () => {
    const answer = { id: 151, name: "Ann Lens", movie_credits: { crew: [] } };
    const fetchMock = vi.fn(async () => Response.json(answer));
    vi.stubGlobal("fetch", fetchMock);

    const person = await fetchTmdbPerson(151, "test-token", today);

    expect(person.name).toBe("Ann Lens");
    const [url, options] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.themoviedb.org/3/person/151?append_to_response=movie_credits");
    expect(options.headers).toMatchObject({ Authorization: "Bearer test-token" });
  });

  it("throws a clear error when TMDB says no", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
    await expect(fetchTmdbPerson(151, "test-token", today)).rejects.toThrow("TMDB answered 404 for person 151");
  });
});
