import { afterEach, describe, expect, it, vi } from "vitest";
import { demoFilms } from "@/lib/demo/films";
import type { TmdbPerson } from "@/lib/tmdb/person";
import { getCrewPage, toCrewPage } from "./person";
import type { Film } from "./types";

// Outside Next.js there is no cache to set a lifetime on.
vi.mock("next/cache", () => ({ cacheLife: () => {} }));

const noFilms = { films: [], total: 0, upcoming: [] };

// A made-up person with two films as cinematographer and one as director.
const person: TmdbPerson = {
  tmdbId: 151,
  name: "Ann Lens",
  photoPath: "/ann.jpg",
  roles: {
    director: {
      films: [{ tmdbId: 30, title: "Her Own Film", year: 2010, posterPath: null }],
      total: 1,
      upcoming: [{ tmdbId: 40, title: "Her Next Film", releaseDate: "2031-05-02", posterPath: "/next.jpg" }],
    },
    cinematography: {
      films: [
        { tmdbId: 20, title: "Newer Film", year: 2017, posterPath: "/newer.jpg" },
        { tmdbId: 10, title: "Older Film", year: 1994, posterPath: "/older.jpg" },
      ],
      total: 2,
      upcoming: [],
    },
    editing: noFilms,
    music: noFilms,
    writing: noFilms,
    // The better known film first, as lib/tmdb/person.ts sorts them. One of them she also directed.
    acting: {
      films: [
        { tmdbId: 50, title: "A Small Part", year: 1999, posterPath: "/part.jpg" },
        { tmdbId: 30, title: "Her Own Film", year: 2010, posterPath: null },
      ],
      total: 2,
      upcoming: [],
    },
  },
};

// Our catalogue has only the older film.
const catalogue: Film[] = [{ ...demoFilms[0], id: "ours", tmdbId: 10 }];

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("toCrewPage", () => {
  it("shows the role asked for, and lists the roles the person has", () => {
    const page = toCrewPage(person, "director", catalogue);
    expect(page).toMatchObject({ personId: 151, name: "Ann Lens", role: "director", total: 1 });
    expect(page?.roles).toEqual(["director", "cinematography", "acting"]);
  });

  it("lists the films the person acted in, in the order they came, as one more job", () => {
    const page = toCrewPage(person, "acting", catalogue);
    expect(page).toMatchObject({ role: "acting", total: 2 });
    expect(page?.films.map((film) => film.tmdbId)).toEqual([50, 30]);
  });

  it("shows a film the person both directed and acted in once under each job, never twice in one", () => {
    const directed = toCrewPage(person, "director", catalogue)?.films.map((film) => film.tmdbId);
    const acted = toCrewPage(person, "acting", catalogue)?.films.map((film) => film.tmdbId);
    expect(directed).toEqual([30]);
    expect(acted?.filter((tmdbId) => tmdbId === 30)).toEqual([30]);
  });

  it("carries the path of the person's photo, and leaves it out when TMDB has none", () => {
    expect(toCrewPage(person, undefined, catalogue)?.photoPath).toBe("/ann.jpg");
    const page = toCrewPage({ ...person, photoPath: null }, undefined, catalogue);
    expect(page).not.toBeNull();
    expect(page).not.toHaveProperty("photoPath");
  });

  it("shows a person who only acts", () => {
    const actor = { ...person, roles: { ...person.roles, director: noFilms, cinematography: noFilms } };
    expect(toCrewPage(actor, undefined, catalogue)).toMatchObject({ role: "acting", roles: ["acting"] });
  });

  it("shows the role with the most films when the job is missing or not one of theirs", () => {
    expect(toCrewPage(person, undefined, catalogue)?.role).toBe("cinematography");
    expect(toCrewPage(person, "music", catalogue)?.role).toBe("cinematography");
  });

  it("links only the films that are in our catalogue", () => {
    const films = toCrewPage(person, "cinematography", catalogue)?.films;
    expect(films).toEqual([
      { tmdbId: 20, title: "Newer Film", year: 2017, poster: "https://image.tmdb.org/t/p/w500/newer.jpg", filmId: undefined },
      { tmdbId: 10, title: "Older Film", year: 1994, poster: "https://image.tmdb.org/t/p/w500/older.jpg", filmId: "ours" },
    ]);
  });

  it("lists the films that are not out yet, with the day each one comes out", () => {
    expect(toCrewPage(person, "director", catalogue)?.upcoming).toEqual([
      { tmdbId: 40, title: "Her Next Film", releaseDate: "2031-05-02", poster: "https://image.tmdb.org/t/p/w500/next.jpg" },
    ]);
    expect(toCrewPage(person, "cinematography", catalogue)?.upcoming).toEqual([]);
  });

  it("gives null for a person with no films in any role", () => {
    const nobody = { ...person, roles: { ...person.roles, director: noFilms, cinematography: noFilms, acting: noFilms } };
    expect(toCrewPage(nobody, undefined, catalogue)).toBeNull();
  });
});

describe("getCrewPage", () => {
  it("gives null, and never calls TMDB, when there is no token", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    expect(await getCrewPage(151, undefined)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
