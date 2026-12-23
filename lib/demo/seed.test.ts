import { expect, it } from "vitest";
import seed from "@/db/seed/demo.json";
import { demoFilms } from "./films";
import { demoPeople } from "./people";
import { demoReviews } from "./reviews";

// "npm run seed" is written in Go, which cannot read these files, so it has its own copy in db/seed/demo.json.

const howToFix = (list: string) =>
  `The ${list} in lib/demo and db/seed/demo.json are different. Make the same change in both files. ` +
  "Keep every uuid as it is, and give a new film or person the next one.";

/** A copy of a row without the fields that only one side has. */
function without(row: object, ...fields: string[]) {
  return Object.fromEntries(Object.entries(row).filter(([name]) => !fields.includes(name)));
}

it("seeds the demo's films", () => {
  // The scores stay out of the database, because nobody gave those ratings.
  const films = demoFilms.map((film) => without(film, "everyoneScore", "ratingCount"));
  expect(seed.films.map((film) => without(film, "uuid")), howToFix("films")).toEqual(films);
});

it("seeds the demo's people", () => {
  // A profile has no color.
  const people = demoPeople.map((person) => without(person, "color"));
  expect(seed.people.map((person) => without(person, "uuid")), howToFix("people")).toEqual(people);
});

it("seeds the demo's reviews", () => {
  // The day and how it was seen belong to the log, which the seed does not make.
  const reviews = demoReviews.map((review) =>
    without(review, "watchedOn", "howWatched", "cut", "versionNote", "where", "rewatch"),
  );
  expect(seed.reviews, howToFix("reviews")).toEqual(reviews);
});

it("gives every film and person a uuid of its own", () => {
  const uuids = [...seed.films, ...seed.people].map((row) => row.uuid);
  expect(new Set(uuids).size, "Two rows in db/seed/demo.json have the same uuid.").toBe(uuids.length);
});
