import { describe, expect, it } from "vitest";
import { PEOPLE_CLOSE_SHOWN, PEOPLE_RECENT_FILMS } from "@/lib/config";
import { demoFilms } from "@/lib/demo/films";
import { demoFollowing, demoMatches, demoPeople } from "@/lib/demo/people";
import { demoReviews } from "@/lib/demo/reviews";
import type { Person, Review } from "@/lib/films/types";
import { matchOf } from "./reader";
import { buildPeople, peopleSections, type PersonRow } from "./reviewers";

const person = (name: string): Person => ({ name, color: "#ffffff" });

const review = (id: string, filmId: string, author: string, watchedOn = "2025-12-01"): Review => ({
  id,
  filmId,
  author,
  rating: 4,
  watchedOn,
  text: "A review.",
});

const names = (rows: PersonRow[]) => rows.map((row) => row.person.name);

describe("matchOf", () => {
  it("gives the stored match percent", () => {
    expect(matchOf({ following: [], matches: { ann: 62 } }, "ann")).toBe(62);
  });

  it("is null with no reader, no match, or a match of zero or less", () => {
    expect(matchOf(null, "ann")).toBeNull();
    expect(matchOf({ following: [], matches: {} }, "ann")).toBeNull();
    expect(matchOf({ following: [], matches: { ann: 0, bo: -8 } }, "ann")).toBeNull();
    expect(matchOf({ following: [], matches: { ann: 0, bo: -8 } }, "bo")).toBeNull();
  });
});

describe("buildPeople", () => {
  it("gives each person their match, newest review and latest films", () => {
    const reviews = [review("1", "orbit", "ann", "2025-12-01"), review("2", "motel", "ann", "2025-12-05")];
    const [ann] = buildPeople([person("ann")], demoFilms, reviews, { following: [], matches: { ann: 62 } });
    expect(ann.match).toBe(62);
    expect(ann.latest?.review.id).toBe("2");
    expect(ann.recent.map((entry) => entry.film.id)).toEqual(["motel", "orbit"]);
  });

  it("keeps a person who wrote nothing, with no review to show", () => {
    const [quiet] = buildPeople([person("quiet")], demoFilms, [], null);
    expect(quiet).toMatchObject({ match: null, latest: null, recent: [] });
  });

  it("shows a film once, with the latest review of it", () => {
    const reviews = [review("old", "orbit", "ann", "2025-11-01"), review("new", "orbit", "ann", "2025-12-01")];
    const [ann] = buildPeople([person("ann")], demoFilms, reviews, null);
    expect(ann.recent.map((entry) => entry.review.id)).toEqual(["new"]);
  });

  it("ignores reviews of films we do not have", () => {
    const [ann] = buildPeople([person("ann")], demoFilms, [review("1", "missing", "ann")], null);
    expect(ann.latest).toBeNull();
  });

  it("keeps to the configured number of recent films", () => {
    const reviews = demoFilms.map((film, i) => review(`${i}`, film.id, "ann"));
    const [ann] = buildPeople([person("ann")], demoFilms, reviews, null);
    expect(ann.recent).toHaveLength(PEOPLE_RECENT_FILMS);
  });
});

describe("peopleSections", () => {
  const row = (name: string, match: number | null, watchedOn?: string): PersonRow => {
    const film = demoFilms[0];
    const latest = watchedOn ? { review: review(name, film.id, name, watchedOn), film } : null;
    return { person: person(name), match, latest, recent: [] };
  };

  it("lists the people the reader follows, whoever watched something most lately first", () => {
    const rows = [row("ann", 90, "2025-12-01"), row("bo", null, "2025-12-09"), row("cy", 10, "2025-12-05")];
    expect(names(peopleSections(rows, ["ann", "bo", "cy"]).following)).toEqual(["bo", "cy", "ann"]);
  });

  it("puts a followed person who wrote nothing last, and equals in alphabetical order", () => {
    const rows = [row("zed", null), row("bo", null, "2025-12-01"), row("ann", null, "2025-12-01")];
    expect(names(peopleSections(rows, ["zed", "bo", "ann"]).following)).toEqual(["ann", "bo", "zed"]);
  });

  it("lists people not followed by how close their taste is, closest first", () => {
    const rows = [row("ann", 40), row("bo", 90), row("cy", 65)];
    const lists = peopleSections(rows, []);
    expect(names(lists.close)).toEqual(["bo", "cy", "ann"]);
    expect(lists.following).toEqual([]);
  });

  it("leaves out people with no match, however lately or how much they wrote", () => {
    const rows = [row("ann", null, "2025-12-20"), row("bo", 12)];
    expect(names(peopleSections(rows, []).close)).toEqual(["bo"]);
  });

  it("never lists a followed person under close taste", () => {
    const lists = peopleSections([row("ann", 90), row("bo", 80)], ["ann"]);
    expect(names(lists.following)).toEqual(["ann"]);
    expect(names(lists.close)).toEqual(["bo"]);
  });

  it("moves a person to Following once they are followed", () => {
    const rows = [row("ann", 90), row("bo", 80)];
    expect(names(peopleSections(rows, ["bo"]).following)).toEqual(["bo"]);
    expect(names(peopleSections(rows, ["bo"]).close)).toEqual(["ann"]);
  });

  it("breaks an equal match by name", () => {
    expect(names(peopleSections([row("cy", 50), row("ann", 50)], []).close)).toEqual(["ann", "cy"]);
  });

  it("caps the close list at the configured number", () => {
    const rows = Array.from({ length: PEOPLE_CLOSE_SHOWN + 5 }, (_, i) => row(`p${i}`, 50));
    expect(peopleSections(rows, []).close).toHaveLength(PEOPLE_CLOSE_SHOWN);
  });

  it("is two empty lists with nobody", () => {
    expect(peopleSections([], [])).toEqual({ following: [], close: [] });
  });

  it("splits the demo people into the two lists", () => {
    const reader = { following: demoFollowing, matches: demoMatches };
    const lists = peopleSections(buildPeople(demoPeople, demoFilms, demoReviews, reader), demoFollowing);
    expect(names(lists.following).sort()).toEqual([...demoFollowing].sort());
    expect(names(lists.close)).toEqual(["ojas_k", "dollyzoom"]);
  });
});
