import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WIKIDATA_QUERY_MAX_ROWS, WIKIDATA_USER_AGENT } from "@/lib/config";
import { resetWikimediaForTests } from "./ask";
import { awardsFromAnswer, awardsQuery, fetchWikidataAwards } from "./wikidata";

// Wikidata's answer about Lady Bird (Q27480769), as recorded in December 2026. Wikidata's facts are CC0.
const ladyBird: unknown = JSON.parse(readFileSync(new URL("./fixtures/lady-bird-wikidata.json", import.meta.url), "utf8"));

const ENTITY = "http://www.wikidata.org/entity/";
const ACTRESS = "Q103618"; // Academy Award for Best Actress
const GOLDEN_LION = "Q209459";

/** One row of an answer, the way the query service writes it. */
function row(kind: string, award: string, rest: Record<string, string> = {}) {
  const values: Record<string, { value: string }> = { kind: { value: kind }, award: { value: ENTITY + award } };
  for (const [name, value] of Object.entries(rest)) values[name] = { value };
  return values;
}

function answer(...rows: unknown[]) {
  return { results: { bindings: rows } };
}

beforeEach(() => resetWikimediaForTests());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("awardsQuery", () => {
  const query = awardsQuery("Q27480769");

  it("asks about the film's page and the people's pages in one query of four parts", () => {
    expect(query.match(/\bUNION\b/g)).toHaveLength(3);
    expect(query).toContain("wd:Q27480769 p:P166 ?statement");
    expect(query).toContain("wd:Q27480769 p:P1411 ?statement");
    // A person's award is found by its "for work" note pointing at the film, so no request per person.
    expect(query).toContain("?statement pq:P1686 wd:Q27480769 . ?person p:P166 ?statement");
    expect(query).toContain("?statement pq:P1686 wd:Q27480769 . ?person p:P1411 ?statement");
    for (const kind of ["film-won", "film-nominated", "person-won", "person-nominated"]) expect(query).toContain(`"${kind}"`);
  });

  it("asks how exact each date is, and for the rank of each statement", () => {
    expect(query.match(/pqv:P585 \?when/g)).toHaveLength(4);
    expect(query.match(/wikibase:timePrecision \?precision/g)).toHaveLength(4);
    expect(query.match(/wikibase:rank \?rank/g)).toHaveLength(4);
  });

  it("asks for a name in English, and in the language Wikidata uses for names that are the same everywhere", () => {
    expect(query.match(/LANG\(\?english\) = "en"/g)).toHaveLength(4);
    expect(query.match(/LANG\(\?anyLanguage\) = "mul"/g)).toHaveLength(4);
  });

  it("only looks up a name where the person is already found", () => {
    // Looked up where ?person may be missing, the name pattern matches every name in Wikidata.
    // On the film's page the person is a note that may be missing, so the lookup stays inside the same OPTIONAL.
    const lines = query.split("\n").filter((line) => line.includes("rdfs:label"));
    expect(lines).toHaveLength(4);
    for (const line of lines.slice(0, 2)) {
      expect(line.trim()).toMatch(/^OPTIONAL \{ \?statement pq:P(1346|2453) \?person \. OPTIONAL \{ \?person rdfs:label .* \} \}$/);
    }
    // On a person's page the person is always there: they are the page.
    const parts = query.split("UNION");
    for (const part of parts.slice(2)) expect(part).toMatch(/\?person p:P(166|1411) \?statement/);
  });

  it("never asks for more rows than the limit", () => {
    expect(query.trimEnd().endsWith(`LIMIT ${WIKIDATA_QUERY_MAX_ROWS}`)).toBe(true);
  });

  it("refuses anything that is not a Wikidata id", () => {
    for (const id of ["", "tt0050083", "Q1 } UNION { ?s ?p ?o", "Q1|Q2", "q12"]) {
      expect(() => awardsQuery(id), id).toThrow("Not a Wikidata id");
    }
  });
});

describe("awardsFromAnswer", () => {
  it("reads the recorded answer for Lady Bird", () => {
    const awards = awardsFromAnswer(ladyBird);
    const byName = Object.fromEntries(awards.map((award) => [`${award.name}|${award.won}`, award]));

    // On the film's page, with the day of the ceremony.
    expect(byName["Academy Award for Best Picture|false"]).toMatchObject({ year: 2018 });
    // On Saoirse Ronan's page, "for work" on the film.
    expect(byName["Academy Award for Best Actress|false"]).toEqual({
      name: "Academy Award for Best Actress",
      won: false,
      year: 2018,
      people: ["Saoirse Ronan"],
    });
    // Wikidata knows this one only to the year, so it is a rough year and not a year.
    expect(byName["Golden Globe for Best Actress, Musical or Comedy|true"]).toEqual({
      name: "Golden Globe for Best Actress, Musical or Comedy",
      won: true,
      roughYear: 2018,
      people: ["Saoirse Ronan"],
    });
    expect(awards).toHaveLength(6);
    // Wikidata does not have the film's own Golden Globe at all. Wikipedia does: see film.test.ts.
    expect(byName).not.toHaveProperty("Golden Globe for Best Motion Picture, Musical or Comedy|true");
  });

  it("tells a win from a nomination by the part of the query the row came from", () => {
    const awards = awardsFromAnswer(
      answer(row("person-won", ACTRESS, { english: "Emma Stone" }), row("person-nominated", ACTRESS, { english: "Emma Stone" })),
    );
    expect(awards.map((award) => award.won)).toEqual([true, false]);
  });

  it("names everyone an award went to, once each", () => {
    const awards = awardsFromAnswer(
      answer(
        row("person-nominated", ACTRESS, { english: "Bette Davis" }),
        row("person-nominated", ACTRESS, { english: "Anne Baxter" }),
        row("person-nominated", ACTRESS, { english: "Bette Davis" }),
      ),
    );
    expect(awards).toEqual([{ name: "Academy Award for Best Actress", won: false, people: ["Bette Davis", "Anne Baxter"] }]);
  });

  it("uses the name in every language when there is none in English", () => {
    const awards = awardsFromAnswer(
      answer(row("person-won", ACTRESS, { anyLanguage: "Emma Stone" }), row("person-won", ACTRESS, { english: "Emma Stone", anyLanguage: "E. Stone" })),
    );
    expect(awards[0].people).toEqual(["Emma Stone"]);
  });

  it("keeps a date known to the day apart from one known only to the year", () => {
    const awards = awardsFromAnswer(
      answer(
        row("film-won", GOLDEN_LION, { date: "1951-09-10T00:00:00Z", precision: "11" }),
        row("film-nominated", GOLDEN_LION, { date: "1951-01-01T00:00:00Z", precision: "9" }),
        row("person-won", ACTRESS, { english: "A B", date: "1951-01-01T00:00:00Z" }),
      ),
    );
    expect(awards[0]).toEqual({ name: "Golden Lion", won: true, year: 1951, people: [] });
    expect(awards[1]).toEqual({ name: "Golden Lion", won: false, roughYear: 1951, people: [] });
    // With nothing said about how exact the date is, it is taken as the less sure kind.
    expect(awards[2]).toMatchObject({ roughYear: 1951 });
    expect(awards[2]).not.toHaveProperty("year");
  });

  it("takes the latest year among the rows for one award", () => {
    const awards = awardsFromAnswer(
      answer(
        row("film-won", GOLDEN_LION, { date: "2018-01-23T00:00:00Z", precision: "11" }),
        row("film-won", GOLDEN_LION, { date: "2017-12-11T00:00:00Z", precision: "11" }),
      ),
    );
    expect(awards[0].year).toBe(2018);
  });

  it("leaves out a statement Wikidata's editors marked as wrong", () => {
    const awards = awardsFromAnswer(
      answer(
        row("film-won", GOLDEN_LION, { rank: "http://wikiba.se/ontology#DeprecatedRank" }),
        row("person-won", ACTRESS, { english: "A B", rank: "http://wikiba.se/ontology#NormalRank" }),
      ),
    );
    expect(awards.map((award) => award.name)).toEqual(["Academy Award for Best Actress"]);
  });

  it("only believes a film's own award from the film's page", () => {
    // One such statement on a director's page gives Oldboy a Venice prize it never won.
    expect(awardsFromAnswer(answer(row("person-won", GOLDEN_LION, { english: "Park Chan-wook" })))).toEqual([]);
    expect(awardsFromAnswer(answer(row("film-won", GOLDEN_LION)))).toHaveLength(1);
  });

  it("leaves out an award we do not show, and a row it cannot read", () => {
    const awards = awardsFromAnswer(
      answer(row("film-won", "Q42"), row("something-else", GOLDEN_LION), { kind: { value: "film-won" } }, "not a row", null, row("film-won", GOLDEN_LION)),
    );
    expect(awards).toEqual([{ name: "Golden Lion", won: true, people: [] }]);
  });

  it("throws when the answer is not an answer", () => {
    expect(() => awardsFromAnswer({ error: "timeout" })).toThrow();
    expect(() => awardsFromAnswer(null)).toThrow();
  });
});

describe("fetchWikidataAwards", () => {
  it("makes one request to the query service, saying who we are", async () => {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => Response.json(ladyBird));
    vi.stubGlobal("fetch", fetchMock);

    const awards = await fetchWikidataAwards("Q27480769");

    expect(awards).toHaveLength(6);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe("https://query.wikidata.org/sparql");
    expect(url.searchParams.get("query")).toBe(awardsQuery("Q27480769"));
    expect(fetchMock.mock.calls[0][1].headers).toEqual({
      "User-Agent": WIKIDATA_USER_AGENT,
      Accept: "application/sparql-results+json",
    });
  });

  it("gives an empty list, not null, for a film with no awards", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(answer())));
    await expect(fetchWikidataAwards("Q1")).resolves.toEqual([]);
  });

  it("gives null and never throws when Wikidata fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const failures = [
      async () => new Response("too many", { status: 429 }),
      async () => new Response("<html>not json</html>"),
      async () => Response.json({ unexpected: true }),
      async () => {
        throw new Error("network down");
      },
    ];
    for (const failure of failures) {
      resetWikimediaForTests();
      vi.stubGlobal("fetch", vi.fn(failure));
      await expect(fetchWikidataAwards("Q1")).resolves.toBeNull();
    }
  });

  it("asks nothing for an id that is not a Wikidata id", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchWikidataAwards("Q1 } DROP")).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
