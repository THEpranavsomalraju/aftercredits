import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetWikimediaForTests } from "./ask";
import { loadFilmAwards } from "./film";

// "use cache" and cacheLife only mean something inside Next.js.
vi.mock("next/cache", () => ({ cacheLife: () => {} }));

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

const ARTICLE = "https://en.wikipedia.org/wiki/Lady_Bird_(film)";
const LIST = "https://en.wikipedia.org/wiki/List_of_accolades_received_by_Lady_Bird_(film)";
const pages: Record<string, string> = {
  [ARTICLE]: fixture("lady-bird-article.html"),
  [LIST]: fixture("lady-bird-list.html"),
};
const wikidataAnswer = fixture("lady-bird-wikidata.json");

/** Stands in for both sources. Each can be made to fail. */
function sources({ wikidata = true, wikipedia = true } = {}) {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.startsWith("https://query.wikidata.org/")) {
      return wikidata ? new Response(wikidataAnswer) : new Response("error", { status: 500 });
    }
    return wikipedia && url in pages ? new Response(pages[url]) : new Response("error", { status: 500 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => {
  resetWikimediaForTests();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("loadFilmAwards", () => {
  it("merges what both sources say, and credits each for what it gave", async () => {
    const fetchMock = sources();

    const { found, answered } = await loadFilmAwards("Q27480769", "Lady Bird (film)");

    expect(answered).toBe("complete");
    // One query to Wikidata, the article, and the list the article points to. Nothing per person.
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const told = Object.fromEntries((found?.awards ?? []).map((award) => [award.name, award]));
    // Only Wikipedia has the film's own Golden Globe.
    expect(told["Golden Globe for Best Motion Picture, Musical or Comedy"]).toEqual({
      name: "Golden Globe for Best Motion Picture, Musical or Comedy",
      won: true,
      year: 2018,
      people: [],
      sources: ["wikipedia"],
    });
    // Both have this one. Wikidata knows only the year, so the year shown is Wikipedia's.
    expect(told["Golden Globe for Best Actress, Musical or Comedy"]).toEqual({
      name: "Golden Globe for Best Actress, Musical or Comedy",
      won: true,
      year: 2018,
      people: ["Saoirse Ronan"],
      sources: ["wikipedia", "wikidata"],
    });
    expect(told["Academy Award for Best Picture"]).toMatchObject({ won: false, people: [], sources: ["wikidata", "wikipedia"] });
    expect(found?.awards).toHaveLength(11);
    expect(found?.awards.slice(0, 2).every((award) => award.won)).toBe(true);

    expect(found?.credits).toEqual([
      { source: "wikidata", title: "Wikidata", url: "https://www.wikidata.org/wiki/Q27480769" },
      { source: "wikipedia", title: "List of accolades received by Lady Bird (film)", url: LIST },
    ]);
    expect(found?.firstRelease).toEqual({ date: "2017-09-01", place: "Telluride" });
    expect(found?.article).toEqual({ source: "wikipedia", title: "Lady Bird (film)", url: ARTICLE });
  });

  it("shows what Wikidata has when Wikipedia fails, and credits only Wikidata", async () => {
    sources({ wikipedia: false });
    const { found, answered } = await loadFilmAwards("Q27480769", "Lady Bird (film)");

    expect(answered).toBe("partial");
    expect(found?.awards.map((award) => award.sources)).toEqual(Array(6).fill(["wikidata"]));
    // The Golden Globe has no year here: Wikidata knows it only to the year, which is not sure enough for a ceremony.
    expect(found?.awards[0]).toEqual({
      name: "Golden Globe for Best Actress, Musical or Comedy",
      won: true,
      people: ["Saoirse Ronan"],
      sources: ["wikidata"],
    });
    expect(found?.credits.map((credit) => credit.source)).toEqual(["wikidata"]);
    expect(found).not.toHaveProperty("firstRelease");
    expect(found).not.toHaveProperty("article");
  });

  it("shows what Wikipedia has when Wikidata fails, and credits only Wikipedia", async () => {
    sources({ wikidata: false });
    const { found, answered } = await loadFilmAwards("Q27480769", "Lady Bird (film)");

    expect(answered).toBe("partial");
    expect(found?.awards).toHaveLength(11);
    expect(found?.awards.every((award) => award.sources.join() === "wikipedia")).toBe(true);
    expect(found?.credits.map((credit) => credit.source)).toEqual(["wikipedia"]);
  });

  it("says so when neither source answers", async () => {
    sources({ wikidata: false, wikipedia: false });
    await expect(loadFilmAwards("Q27480769", "Lady Bird (film)")).resolves.toEqual({ found: null, answered: "failed" });
  });

  it("asks only Wikidata about a film with no Wikipedia article, and that is a full answer", async () => {
    const fetchMock = sources();
    const { found, answered } = await loadFilmAwards("Q27480769", "");

    expect(answered).toBe("complete");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(found?.credits.map((credit) => credit.source)).toEqual(["wikidata"]);
  });

  it("credits nobody for a film with no awards", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.startsWith("https://query.wikidata.org/") ? Response.json({ results: { bindings: [] } }) : new Response("<p>A film.</p>"),
      ),
    );
    await expect(loadFilmAwards("Q1", "Some film")).resolves.toEqual({ found: { awards: [], credits: [] }, answered: "complete" });
  });

  it("never asks both sources at once", async () => {
    let open = 0;
    let mostOpen = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        open++;
        mostOpen = Math.max(mostOpen, open);
        await new Promise((done) => setTimeout(done, 1));
        open--;
        return url.startsWith("https://query.wikidata.org/") ? new Response(wikidataAnswer) : new Response(pages[url]);
      }),
    );
    await loadFilmAwards("Q27480769", "Lady Bird (film)");
    expect(mostOpen).toBe(1);
  });
});
