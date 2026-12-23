// Checks every entry of lib/films/programme-pools.ts against TMDB. Run it after you change that file:
//
//   node scripts/check-programme.mjs
//
// It needs TMDB_READ_TOKEN in .env.local and Node 24 or newer, and makes a few thousand requests, so it takes
// a minute or two. It is not part of `npm run check`: the tests there check the file's shape without the network
// (lib/films/programme-pools.test.ts). It prints each place's and each year's row, for a person to read, and
// ends with every entry that failed. The rules it checks are the ones lib/films/layers.ts applies on the page.

import {
  ANNIVERSARY_MIN_VOTES,
  ANNIVERSARY_YEARS,
  PROGRAMME_BILL_LINE_MAX_CHARS,
  FEATURE_MAX_DIRECTORS,
  FEATURE_MIN_MINUTES,
  FILMS_DIRECTOR_CHECKED,
  FILMS_DIRECTOR_MIN_FEATURES,
  FILMS_ROW_SIZE,
  TMDB_LISTED_MIN_VOTES,
} from "../lib/config.ts";
import { DIRECTORS, DOUBLE_BILLS, PLACES } from "../lib/films/programme-pools.ts";

try {
  process.loadEnvFile(new URL("../.env.local", import.meta.url));
} catch {
  // No file: the token may be in the environment already.
}
const token = process.env.TMDB_READ_TOKEN ?? "";
if (token === "") {
  console.error("Put TMDB_READ_TOKEN in .env.local first.");
  process.exit(1);
}

const today = new Date().toISOString().slice(0, 10);
const failures = [];
const fail = (line) => failures.push(line);

async function tmdb(path) {
  for (let attempt = 1; ; attempt += 1) {
    // A request that hangs or fails is tried again, like one TMDB turns away for being one too many.
    const response = await fetch(`https://api.themoviedb.org/3${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    if (response?.ok) return response.json();
    if (response?.status === 404) return null;
    if (attempt >= 6) throw new Error(`TMDB answered ${response?.status ?? "nothing"} for ${path}`);
    await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
  }
}

/** Runs `work` over every item, a few at a time, so TMDB is not asked for everything at once. */
async function each(items, work) {
  let next = 0;
  const runner = async () => {
    while (next < items.length) await work(items[next++]);
  };
  await Promise.all(Array.from({ length: 6 }, runner));
}

/** A name or title without accents, case or punctuation, so "Yasujirō Ozu" and "Yasujiro Ozu" are the same. */
const plain = (text) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, "")
    .replace(/\s+/g, " ")
    .trim();

console.log(`Checking ${DIRECTORS.length} directors.`);
await each(DIRECTORS, async (director) => {
  const person = await tmdb(`/person/${director.id}?append_to_response=movie_credits`);
  if (!person) return fail(`Director ${director.id} (${director.name}) is not on TMDB.`);
  if (!plain(person.name).startsWith(plain(director.name))) {
    return fail(`Director ${director.id} is ${person.name} on TMDB, not ${director.name}.`);
  }
  const directed = new Map();
  for (const credit of person.movie_credits.crew) {
    const out = /^\d{4}-\d{2}-\d{2}$/.test(credit.release_date ?? "") && credit.release_date <= today;
    if (credit.job === "Director" && !credit.adult && out) directed.set(credit.id, credit);
  }
  const checked = [...directed.values()].sort((a, b) => b.vote_count - a.vote_count).slice(0, FILMS_DIRECTOR_CHECKED);
  let features = 0;
  for (const credit of checked) {
    const film = await tmdb(`/movie/${credit.id}?append_to_response=credits`);
    const directors = film?.credits.crew.filter((one) => one.job === "Director") ?? [];
    const theirs = directors.some((one) => one.id === director.id) && directors.length <= FEATURE_MAX_DIRECTORS;
    if (film && theirs && (film.runtime ?? 0) >= FEATURE_MIN_MINUTES) features += 1;
  }
  if (features < FILMS_DIRECTOR_MIN_FEATURES) fail(`${director.name} has ${features} features, fewer than ${FILMS_DIRECTOR_MIN_FEATURES}.`);
});

console.log(`Checking ${DOUBLE_BILLS.length} double bills.`);
await each(DOUBLE_BILLS, async (bill) => {
  if ([...bill.line].length > PROGRAMME_BILL_LINE_MAX_CHARS) fail(`This line is too long: ${bill.line}`);
  for (const listed of bill.films) {
    const film = await tmdb(`/movie/${listed.id}`);
    if (!film) fail(`Film ${listed.id} (${listed.title}) is not on TMDB.`);
    else if (plain(film.title) !== plain(listed.title) || Number(film.release_date.slice(0, 4)) !== listed.year) {
      fail(`Film ${listed.id} is ${film.title} (${film.release_date.slice(0, 4)}) on TMDB, not ${listed.title} (${listed.year}).`);
    } else if (!film.poster_path) fail(`${listed.title} (${listed.year}) has no poster.`);
    else if (film.adult) fail(`${listed.title} (${listed.year}) is marked as adult.`);
  }
});

/** The row for one discover address, as lib/tmdb/lists.ts ranks it: the most seen films, best rated first. */
async function rowOf(query) {
  const list = await tmdb(`/discover/movie?include_adult=false&include_video=false&sort_by=vote_count.desc&${query}`);
  return list.results
    .filter((film) => film.poster_path && !film.adult)
    .sort((a, b) => b.vote_average - a.vote_average)
    .slice(0, FILMS_ROW_SIZE)
    .map((film) => `${film.title} (${film.release_date.slice(0, 4)})`);
}

console.log(`Checking ${PLACES.length} places and times.\n`);
const codes = new Set((await tmdb("/configuration/countries")).map((country) => country.iso_3166_1));
const rows = new Map();
await each(PLACES, async (place) => {
  const label = `${place.name}, ${place.from} to ${place.to}`;
  if (!codes.has(place.code)) return fail(`${label}: TMDB has no country ${place.code}.`);
  const dates = `primary_release_date.gte=${place.from}-01-01&primary_release_date.lte=${place.to}-12-31`;
  const row = await rowOf(`with_origin_country=${place.code}&${dates}&vote_count.gte=${TMDB_LISTED_MIN_VOTES}`);
  rows.set(place, `${label}: ${row.join(" | ")}`);
  if (row.length < FILMS_ROW_SIZE) fail(`${label} has ${row.length} films, fewer than ${FILMS_ROW_SIZE}.`);
});
for (const place of PLACES) console.log(rows.get(place));

console.log("\nThe anniversary years, this year and next.\n");
const thisYear = Number(today.slice(0, 4));
for (const now of [thisYear, thisYear + 1]) {
  for (const years of ANNIVERSARY_YEARS) {
    const row = await rowOf(`primary_release_year=${now - years}&vote_count.gte=${ANNIVERSARY_MIN_VOTES}`);
    console.log(`${now - years}: ${row.join(" | ")}`);
    if (row.length < FILMS_ROW_SIZE) fail(`${now - years} has ${row.length} films, fewer than ${FILMS_ROW_SIZE}.`);
  }
}

console.log(failures.length === 0 ? "\nEvery entry is good." : `\n${failures.length} failed:\n${failures.join("\n")}`);
process.exit(failures.length === 0 ? 0 : 1);
