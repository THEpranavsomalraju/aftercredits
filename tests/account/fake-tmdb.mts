import { readFileSync } from "node:fs";

// Stands in for TMDB (api.themoviedb.org) on the one copy of the site that the Letterboxd import is walked on
// (tests/account/whole-path-letterboxd.spec.ts). See playwright.account.config.ts, which loads this file into that
// copy before anything else runs. No request leaves the machine: every question to TMDB is answered here.
//
// It knows the made-up films in made-up-tmdb.json and nothing else. It answers the two questions an import asks,
// in TMDB's own shape: a search by title and year, and one film with its credits. To anything else it says "not
// found", as TMDB does for an id it does not have, which the site takes as a film or a row it cannot show.

type MadeUpFilm = { id: number; title: string; year: number; runtime: number; director: { id: number; name: string }; country: string };

const { films } = JSON.parse(readFileSync(new URL("./made-up-tmdb.json", import.meta.url), "utf8")) as { films: MadeUpFilm[] };

const plain = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** One film as a search lists it. */
const listed = (film: MadeUpFilm) => ({
  id: film.id,
  title: film.title,
  original_title: film.title,
  release_date: `${film.year}-05-25`,
  poster_path: null,
  vote_average: 7.2,
  vote_count: 900,
});

/** One film as its own page gives it, with what "append_to_response" adds. */
const whole = (film: MadeUpFilm) => ({
  ...listed(film),
  adult: false,
  runtime: film.runtime,
  overview: "",
  genres: [{ name: "Drama" }],
  backdrop_path: null,
  original_language: "en",
  production_countries: [{ name: film.country }],
  credits: { crew: [{ id: film.director.id, job: "Director", name: film.director.name }], cast: [] },
  external_ids: { wikidata_id: null },
  release_dates: { results: [] },
});

function answerFor(url: URL): Response {
  const path = url.pathname.replace(/^\/3/, "");
  if (path === "/search/movie") {
    const wanted = plain(url.searchParams.get("query") ?? "");
    const year = url.searchParams.get("year");
    const found = films.filter((film) => plain(film.title) === wanted && (year === null || Math.abs(film.year - Number(year)) <= 1));
    return Response.json({ page: 1, results: found.map(listed), total_pages: 1, total_results: found.length });
  }
  const film = /^\/movie\/(\d+)$/.exec(path);
  const known = film && films.find((one) => one.id === Number(film[1]));
  if (known) return Response.json(whole(known));
  return Response.json({ success: false, status_code: 34, status_message: "The resource you requested could not be found." }, { status: 404 });
}

const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  return url.hostname === "api.themoviedb.org" ? answerFor(url) : real(input, init);
};
