import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WIKIDATA_USER_AGENT, WIKIPEDIA_PLACE_MAX_CHARS } from "@/lib/config";
import { resetWikimediaForTests } from "./ask";
import {
  accoladesListTitle,
  accoladesPart,
  articleUrl,
  awardsInHtml,
  awardsInTable,
  fetchWikipediaFilm,
  firstRelease,
  isArticleTitle,
  oneYear,
  peopleIn,
} from "./wikipedia";

// Parts of Wikipedia pages as recorded in December 2026. Each file says which article it is from.
const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const rearWindow = fixture("rear-window-article.html");
const ladyBird = fixture("lady-bird-article.html");
const ladyBirdList = fixture("lady-bird-list.html");

/** A small table of awards, written by hand for the cases the recorded pages do not have. */
function table(headings: string[], ...rows: string[][]): string {
  const cells = (tag: string, row: string[]) => `<tr>${row.map((cell) => `<${tag}>${cell}</${tag}>`).join("")}</tr>`;
  return `<table class="wikitable">${cells("th", headings)}${rows.map((row) => cells("td", row)).join("")}</table>`;
}

beforeEach(() => resetWikimediaForTests());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("isArticleTitle and articleUrl", () => {
  it("knows what can be a title", () => {
    expect(isArticleTitle("Lady Bird (film)")).toBe(true);
    expect(isArticleTitle("Amélie")).toBe(true);
    for (const title of ["", "  ", "a#b", "a|b", "<script>", "a\nb", "[[x]]", "x".repeat(256)]) {
      expect(isArticleTitle(title), title).toBe(false);
    }
  });

  it("writes the address of an article, safe to put in a link", () => {
    expect(articleUrl("Lady Bird (film)")).toBe("https://en.wikipedia.org/wiki/Lady_Bird_(film)");
    expect(articleUrl("8½")).toBe("https://en.wikipedia.org/wiki/8%C2%BD");
    expect(articleUrl("a/b?c=d&e")).toBe("https://en.wikipedia.org/wiki/a%2Fb%3Fc%3Dd%26e");
  });
});

describe("accoladesPart", () => {
  it("is the part under the awards heading, down to the next heading as big", () => {
    const part = accoladesPart(rearWindow);
    expect(part).toContain("Academy Awards");
    expect(part).not.toContain("After the awards");
  });

  it("keeps the smaller headings inside it", () => {
    const html = `<h2 id="Plot">Plot</h2>p<h2 id="Awards_and_honors">Awards</h2>a<h3 id="Lists">Lists</h3>b<h2 id="Legacy">Legacy</h2>c`;
    expect(accoladesPart(html)).toBe(`<h2 id="Awards_and_honors">Awards</h2>a<h3 id="Lists">Lists</h3>b`);
  });

  it("finds a smaller heading too, and stops at the next one of its size or bigger", () => {
    const html = `<h2 id="Reception">Reception</h2><h3 id="Accolades">Accolades</h3>a<h3 id="Legacy">Legacy</h3>b`;
    expect(accoladesPart(html)).toBe(`<h3 id="Accolades">Accolades</h3>a`);
  });

  it("is empty when the article has no such heading", () => {
    expect(accoladesPart(`<h2 id="Plot">Plot</h2><h2 id="Awardsxyz">x</h2>`)).toBe("");
  });
});

describe("accoladesListTitle", () => {
  it("finds the film's own list of awards from the note under the heading", () => {
    expect(accoladesListTitle(ladyBird)).toBe("List of accolades received by Lady Bird (film)");
  });

  it("is undefined for an article that keeps its awards in itself", () => {
    expect(accoladesListTitle(rearWindow)).toBeUndefined();
  });

  it("does not follow a link to a list outside the note, or outside the awards part", () => {
    const link = `<a href="/wiki/x" title="List of accolades received by Moonlight (2016 film)">x</a>`;
    expect(accoladesListTitle(`<h2 id="Accolades">Accolades</h2><p>${link}</p>`)).toBeUndefined();
    expect(accoladesListTitle(`<h2 id="Plot">Plot</h2><div class="hatnote">${link}</div>`)).toBeUndefined();
    expect(accoladesListTitle(`<h2 id="Accolades">Accolades</h2><div role="note" class="hatnote navigation-not-searchable">${link}</div>`)).toBe(
      "List of accolades received by Moonlight (2016 film)",
    );
  });

  it("does not follow a note to some other kind of page", () => {
    const note = `<h2 id="Accolades">A</h2><div class="hatnote"><a title="90th Academy Awards">x</a></div>`;
    expect(accoladesListTitle(note)).toBeUndefined();
  });
});

describe("oneYear", () => {
  it("gives the one year written", () => {
    expect(oneYear("January 7, 2018")).toBe(2018);
    expect(oneYear("2019 Cannes Film Festival")).toBe(2019);
    expect(oneYear("March 4, 2018 and March 5, 2018")).toBe(2018);
  });

  it("gives nothing when there is none, or two, or one too early to be an award", () => {
    expect(oneYear("90th Academy Awards")).toBeUndefined();
    expect(oneYear("1994–1995")).toBeUndefined();
    expect(oneYear("1895")).toBeUndefined();
    expect(oneYear("12018")).toBeUndefined();
  });
});

describe("peopleIn", () => {
  it("gives each person named", () => {
    expect(peopleIn("Greta Gerwig")).toEqual(["Greta Gerwig"]);
    expect(peopleIn("Julius J. Epstein, Philip G. Epstein and Howard Koch")).toEqual(["Julius J. Epstein", "Philip G. Epstein", "Howard Koch"]);
    expect(peopleIn("Ewa Braun<br>Allan Starski")).toEqual(["Ewa Braun", "Allan Starski"]);
    expect(peopleIn("Jodie Foster &amp; Martin Scorsese")).toEqual(["Jodie Foster", "Martin Scorsese"]);
    expect(peopleIn(`<a href="/wiki/x" title="x">Janusz Kamiński</a>`)).toEqual(["Janusz Kamiński"]);
    expect(peopleIn("Lupita Nyong'o; Mahershala Ali")).toEqual(["Lupita Nyong'o", "Mahershala Ali"]);
  });

  it("does not take a film's title, or a note in brackets, for a person", () => {
    expect(peopleIn("<i>Lady Bird</i>")).toEqual([]);
    expect(peopleIn("Jodie Foster (also for <i>Bugsy Malone</i>)")).toEqual(["Jodie Foster"]);
  });

  it("keeps a Jr. with its name", () => {
    expect(peopleIn("Robert Downey, Jr. and Emma Stone")).toEqual(["Robert Downey", "Emma Stone"]);
    expect(peopleIn("Cuba Gooding Jr.")).toEqual(["Cuba Gooding Jr."]);
  });

  it("gives nobody when any name is not a full one", () => {
    // "Joel and Ethan Coen" would give a person called "Joel".
    expect(peopleIn("Joel and Ethan Coen")).toEqual([]);
    expect(peopleIn("Daniels")).toEqual([]);
    expect(peopleIn("The cast of Lady Bird")).toEqual([]);
    expect(peopleIn("The cast of Lady Bird, Greta Gerwig")).toEqual([]);
    expect(peopleIn("Emma Stone, 2 others")).toEqual([]);
    expect(peopleIn("")).toEqual([]);
  });

  it("drops the invisible characters some cells end with", () => {
    expect(peopleIn("Frances McDormand\u2063")).toEqual(["Frances McDormand"]);
  });

  it("names a person once", () => {
    expect(peopleIn("Greta Gerwig, Greta Gerwig")).toEqual(["Greta Gerwig"]);
  });
});

describe("awardsInTable, on recorded pages", () => {
  it("reads a list with a giver, a date, a category, people and a result", () => {
    expect(awardsInHtml(ladyBirdList)).toEqual([
      { name: "Academy Award for Best Picture", won: false, year: 2018, people: ["Scott Rudin", "Eli Bush", "Evelyn O'Neill"] },
      { name: "Academy Award for Best Director", won: false, year: 2018, people: ["Greta Gerwig"] },
      { name: "Academy Award for Best Actress", won: false, year: 2018, people: ["Saoirse Ronan"] },
      { name: "Academy Award for Best Supporting Actress", won: false, year: 2018, people: ["Laurie Metcalf"] },
      { name: "Academy Award for Best Original Screenplay", won: false, year: 2018, people: ["Greta Gerwig"] },
      { name: "BAFTA Award for Best Actress", won: false, year: 2018, people: ["Saoirse Ronan"] },
      { name: "BAFTA Award for Best Supporting Actress", won: false, year: 2018, people: ["Laurie Metcalf"] },
      { name: "Golden Globe for Best Motion Picture, Musical or Comedy", won: true, year: 2018, people: [] },
      { name: "Golden Globe for Best Actress, Musical or Comedy", won: true, year: 2018, people: ["Saoirse Ronan"] },
      { name: "Golden Globe for Best Supporting Actress", won: false, year: 2018, people: ["Laurie Metcalf"] },
      { name: "Golden Globe for Best Screenplay", won: false, year: 2018, people: ["Greta Gerwig"] },
    ]);
  });

  it("leaves out the givers we do not show, though they have the same categories", () => {
    // The recorded list also has the AARP's "Best Picture" and "Best Supporting Actress", which Laurie Metcalf won.
    expect(ladyBirdList).toContain("AARP");
    const awards = awardsInHtml(ladyBirdList);
    expect(awards.find((award) => award.name === "Academy Award for Best Supporting Actress")?.won).toBe(false);
    expect(awards.filter((award) => award.name.includes("Best Picture"))).toHaveLength(1);
  });

  it("reads the table inside a film's own article, where one cell covers several rows", () => {
    expect(awardsInHtml(accoladesPart(rearWindow))).toEqual([
      { name: "Golden Lion", won: false, year: 1954, people: ["Alfred Hitchcock"] },
      { name: "BAFTA Award for Best Film", won: false, year: 1955, people: [] },
      { name: "Academy Award for Best Director", won: false, year: 1955, people: ["Alfred Hitchcock"] },
      { name: "Academy Award for Best Adapted Screenplay", won: false, year: 1955, people: ["John Michael Hayes"] },
      { name: "Academy Award for Best Cinematography", won: false, year: 1955, people: ["Robert Burks"] },
      { name: "Academy Award for Best Sound", won: false, year: 1955, people: ["Loren L. Ryder"] },
    ]);
  });

  it("reads a table with no date column, taking the year from the ceremony each giver links to", () => {
    const awards = awardsInHtml(fixture("taxi-driver-table.html"));
    const told = Object.fromEntries(awards.map((award) => [award.name, award]));

    // "49th Academy Awards" was in 1977, and the link to the "1976 Cannes Film Festival" has the year in it.
    expect(told["Academy Award for Best Actor"]).toEqual({ name: "Academy Award for Best Actor", won: false, year: 1977, people: ["Robert De Niro"] });
    expect(told["Palme d'Or"]).toMatchObject({ won: true, year: 1976 });
    expect(told["Golden Globe for Best Screenplay"]).toMatchObject({ won: false, year: 1977, people: ["Paul Schrader"] });
    // The note in brackets after her name is not part of it.
    expect(told["BAFTA Award for Best Supporting Actress"]).toEqual({
      name: "BAFTA Award for Best Supporting Actress",
      won: true,
      year: 1977,
      people: ["Jodie Foster"],
    });
    // "2nd Place" and "Inducted" are neither a win nor a nomination, and the critics' circles are not shown.
    expect(awards).toHaveLength(11);
    expect(awards.filter((award) => award.won).map((award) => award.name)).toEqual(["BAFTA Award for Best Supporting Actress", "Palme d'Or"]);
  });

  it("reads a table where each giver is a row of its own across the table", () => {
    const awards = awardsInHtml(fixture("grouped-table.html"));
    const told = Object.fromEntries(awards.map((award) => [award.name, award]));

    expect(told["Academy Award for Best Picture"]).toEqual({
      name: "Academy Award for Best Picture",
      won: true,
      year: 1994,
      people: ["Steven Spielberg", "Gerald R. Molen", "Branko Lustig"],
    });
    expect(told["Academy Award for Best Actor"]).toMatchObject({ won: false, people: ["Liam Neeson"] });
    expect(told["Golden Globe for Best Director"]).toMatchObject({ won: true, year: 1994 });
    // This giver's row links to no numbered ceremony, so there is no year, and we do not guess one.
    expect(told["BAFTA Award for Best Direction"]).toEqual({ name: "BAFTA Award for Best Direction", won: true, people: ["Steven Spielberg"] });
    // The editors' guild between them is not a giver we show, and its awards do not fall to the giver above.
    expect(awards.some((award) => award.name.includes("Editing") && award.year === undefined)).toBe(false);
    expect(awards).toHaveLength(20);
  });
});

describe("awardsInTable, on tables written by hand", () => {
  const headings = ["Award", "Date of ceremony", "Category", "Recipient(s)", "Result"];

  it("only reads a row that says Won or Nominated", () => {
    const awards = awardsInTable(
      table(
        headings,
        ["Academy Awards", "March 4, 2018", "Best Picture", "<i>X</i>", "Won"],
        ["Academy Awards", "March 4, 2018", "Best Director", "Ann Lee", "Runner-up"],
        ["Academy Awards", "March 4, 2018", "Best Actress", "Bea Roe", "Pending"],
        ["Academy Awards", "March 4, 2018", "Best Actor", "Cy Poe", "Nominated<sup>[1]</sup>"],
      ),
    );
    expect(awards.map((award) => [award.name, award.won])).toEqual([
      ["Academy Award for Best Picture", true],
      ["Academy Award for Best Actor", false],
    ]);
  });

  it("gathers everyone named for the same award and result, and keeps a winner apart from the nominees", () => {
    const awards = awardsInTable(
      table(
        headings,
        ["Academy Awards", "March 4, 2018", "Best Supporting Actor", "Al Roe", "Nominated"],
        ["Academy Awards", "March 4, 2018", "Best Supporting Actor", "Bo Poe", "Won"],
        ["Academy Awards", "March 4, 2018", "Best Supporting Actor", "Cy Doe", "Nominated"],
      ),
    );
    expect(awards).toEqual([
      { name: "Academy Award for Best Supporting Actor", won: false, year: 2018, people: ["Al Roe", "Cy Doe"] },
      { name: "Academy Award for Best Supporting Actor", won: true, year: 2018, people: ["Bo Poe"] },
    ]);
  });

  it("reads the headings some tables use instead: Organization and Award, Year, Nominee, Outcome", () => {
    const awards = awardsInTable(
      table(["Year", "Organization", "Award", "Nominee", "Outcome"], ["1951", "Venice Film Festival", "Golden Lion", "Akira Kurosawa", "Won"]),
    );
    expect(awards).toEqual([{ name: "Golden Lion", won: true, year: 1951, people: ["Akira Kurosawa"] }]);
  });

  it("finds the headings under a title that runs across the table", () => {
    const html = `<table class="wikitable"><tr><th colspan="3">Awards for the film</th></tr>
      <tr><th>Award</th><th>Category</th><th>Result</th></tr>
      <tr><td>72nd Cannes Film Festival</td><td>Palme d'Or</td><td>Won</td></tr></table>`;
    // A festival's number does not give a year, because festivals have skipped years.
    expect(awardsInTable(html)).toEqual([{ name: "Palme d'Or", won: true, people: [] }]);
  });

  it("knows a giver or a category by the article it links to", () => {
    const awards = awardsInTable(
      table(
        ["Award", "Category", "Result"],
        [`<a href="/wiki/x" title="71st British Academy Film Awards">BAFTA</a>`, `<a href="/wiki/y" title="BAFTA Award for Best Film">Film</a>`, "Nominated"],
      ),
    );
    expect(awards).toEqual([{ name: "BAFTA Award for Best Film", won: false, year: 2018, people: [] }]);
  });

  it("gives nothing for a table that is not a table of awards", () => {
    expect(awardsInTable(table(["Source", "Rating"], ["AllMusic", "4/5"]))).toEqual([]);
    expect(awardsInTable(table(["Year", "List", "Result"], ["1998", "100 Movies", "#9"]))).toEqual([]);
    expect(awardsInTable("<table></table>")).toEqual([]);
  });

  it("gives nothing for a row with cells missing", () => {
    const html = `<table class="wikitable"><tr><th>Award</th><th>Category</th><th>Result</th></tr><tr><td>Academy Awards</td></tr></table>`;
    expect(awardsInTable(html)).toEqual([]);
  });
});

describe("awardsInHtml", () => {
  it("keeps the first table's word when two tables tell of the same award", () => {
    const first = table(["Award", "Date", "Category", "Result"], ["Academy Awards", "2018", "Best Picture", "Nominated"]);
    const second = table(["Award", "Date", "Category", "Result"], ["Academy Awards", "2019", "Best Picture", "Nominated"]);
    expect(awardsInHtml(first + second)).toEqual([{ name: "Academy Award for Best Picture", won: false, year: 2018, people: [] }]);
  });

  it("reads only inside the part it is given", () => {
    // The recorded article has one more awards table after the awards part, which must not be read.
    expect(awardsInHtml(rearWindow).length).toBe(awardsInHtml(accoladesPart(rearWindow)).length + 1);
  });
});

describe("firstRelease", () => {
  it("reads the first release date and its place from the box at the top of the article", () => {
    expect(firstRelease(rearWindow)).toEqual({ date: "1954-08-04", place: "New York City" });
    expect(firstRelease(ladyBird)).toEqual({ date: "2017-09-01", place: "Telluride" });
  });

  const box = (value: string, label = "Release dates") =>
    `<table class="infobox"><tr><th scope="row" class="infobox-label">${label}</th><td class="infobox-data">${value}</td></tr></table>`;
  const day = (written: string, iso: string) => `${written}<span style="display:none"> (<span class="bday dtstart published updated">${iso}</span>)</span>`;

  it("takes only the first of several dates", () => {
    const list = `<div class="plainlist"><ul><li>${day("May 21, 2019", "2019-05-21")} (<a href="/wiki/Cannes">Cannes</a>)</li><li>${day("May 30, 2019", "2019-05-30")} (South Korea)</li></ul></div>`;
    expect(firstRelease(box(list))).toEqual({ date: "2019-05-21", place: "Cannes" });
  });

  it("gives an empty place when the article names none, or writes something too long to be one", () => {
    expect(firstRelease(box(day("May 21, 2019", "2019-05-21"), "Release date"))).toEqual({ date: "2019-05-21", place: "" });
    const long = "x".repeat(WIKIPEDIA_PLACE_MAX_CHARS + 1);
    expect(firstRelease(box(`${day("May 21, 2019", "2019-05-21")} (${long})`))).toEqual({ date: "2019-05-21", place: "" });
  });

  it("is undefined when the box has no release date, or none written as a day", () => {
    expect(firstRelease(box("1954", "Release date"))).toBeUndefined();
    expect(firstRelease(box(day("May 21, 2019", "2019-05-21"), "Running time"))).toBeUndefined();
    expect(firstRelease("<p>no box</p>")).toBeUndefined();
  });
});

describe("fetchWikipediaFilm", () => {
  /** A stand-in for Wikipedia that knows these pages by their address. */
  function wikipedia(pages: Record<string, string>) {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async (url) =>
      url in pages ? new Response(pages[url]) : new Response("Not found", { status: 404 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("reads the awards from the article itself, in one request", async () => {
    const fetchMock = wikipedia({ "https://en.wikipedia.org/wiki/Rear_Window": rearWindow });

    const film = await fetchWikipediaFilm("Rear Window");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].headers).toEqual({ "User-Agent": WIKIDATA_USER_AGENT, Accept: "text/html" });
    expect(film?.awardsPage).toBe("Rear Window");
    expect(film?.awards).toHaveLength(6);
    expect(film?.firstRelease).toEqual({ date: "1954-08-04", place: "New York City" });
  });

  it("reads the awards from the film's own list when the article points to one: one more request", async () => {
    const fetchMock = wikipedia({
      "https://en.wikipedia.org/wiki/Lady_Bird_(film)": ladyBird,
      "https://en.wikipedia.org/wiki/List_of_accolades_received_by_Lady_Bird_(film)": ladyBirdList,
    });

    const film = await fetchWikipediaFilm("Lady Bird (film)");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(film?.awardsPage).toBe("List of accolades received by Lady Bird (film)");
    expect(film?.awards).toHaveLength(11);
    // The first release is still the article's.
    expect(film?.firstRelease).toEqual({ date: "2017-09-01", place: "Telluride" });
  });

  it("gives an article with no awards an empty list, not null", async () => {
    wikipedia({ "https://en.wikipedia.org/wiki/Plain": `<h2 id="Plot">Plot</h2><p>Nothing else.</p>` });
    await expect(fetchWikipediaFilm("Plain")).resolves.toEqual({ awards: [], awardsPage: "Plain" });
  });

  it("gives null and never throws when Wikipedia fails, for the article or for the list", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    wikipedia({});
    await expect(fetchWikipediaFilm("Missing")).resolves.toBeNull();

    resetWikimediaForTests();
    wikipedia({ "https://en.wikipedia.org/wiki/Lady_Bird_(film)": ladyBird });
    await expect(fetchWikipediaFilm("Lady Bird (film)")).resolves.toBeNull();

    resetWikimediaForTests();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")));
    await expect(fetchWikipediaFilm("Rear Window")).resolves.toBeNull();
  });

  it("asks nothing for text that cannot be a title", async () => {
    const fetchMock = wikipedia({});
    await expect(fetchWikipediaFilm("a|b")).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
