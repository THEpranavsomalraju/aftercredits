import { afterEach, describe, expect, it, vi } from "vitest";
import { FILM_ASPECT_RATIOS_SHOWN, WIKIDATA_IDS_PER_REQUEST, WIKIDATA_USER_AGENT } from "@/lib/config";
import {
  aspectRatioText,
  colourText,
  fetchFilmFacts,
  formatAspectRatio,
  isWikidataId,
  toPictureFacts,
  wikipediaTitleOf,
} from "./film";

// Wikidata's real page ids for a few ratios and for the two kinds of picture.
const ACADEMY = "Q1541540";
const FOUR_BY_THREE = "Q20970432";
const FLAT = "Q21037379"; // 1.85:1
const SCOPE = "Q24668302"; // 2.39:1
const TWO_TO_ONE = "Q4218095";
const COLOR = "Q22006653";
const BLACK_AND_WHITE = "Q838368";
// A real Wikidata page that is neither a ratio nor a kind of picture.
const SOMETHING_ELSE = "Q42";

/** One statement linking to a page, shaped as Wikidata sends it. */
function statement(pageId: string, rank = "normal") {
  return { rank, mainsnak: { snaktype: "value", datavalue: { value: { id: pageId }, type: "wikibase-entityid" } } };
}

/** The two things fetch is called with, so a test can read back what was asked. */
type WikidataFetch = (address: string, options: RequestInit) => Promise<Response>;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("isWikidataId", () => {
  it("accepts a Q followed by a number", () => {
    expect(isWikidataId("Q34414")).toBe(true);
    expect(isWikidataId("Q1")).toBe(true);
  });

  it("rejects anything else, so nothing odd reaches an address", () => {
    for (const text of ["", "Q", "q34414", "34414", "P2061", "Q0", "Q12a", " Q12", "Q12|Q13", "Q1&ids=Q2", "Q1/../x"]) {
      expect(isWikidataId(text)).toBe(false);
    }
  });

  it("rejects a number too long to be a Wikidata page", () => {
    expect(isWikidataId("Q99999999999")).toBe(false);
  });
});

describe("formatAspectRatio", () => {
  it("always writes two decimals, the way film people do", () => {
    expect(formatAspectRatio(2.39)).toBe("2.39:1");
    expect(formatAspectRatio(1.85)).toBe("1.85:1");
    expect(formatAspectRatio(1.33)).toBe("1.33:1");
    expect(formatAspectRatio(2.2)).toBe("2.20:1");
    expect(formatAspectRatio(2)).toBe("2.00:1");
  });
});

describe("aspectRatioText", () => {
  it("names one ratio", () => {
    expect(aspectRatioText([SCOPE])).toBe("2.39:1");
    expect(aspectRatioText([TWO_TO_ONE])).toBe("2.00:1");
  });

  it("writes 4:3 and the Academy ratio as film people do", () => {
    expect(aspectRatioText([FOUR_BY_THREE])).toBe("1.33:1");
    expect(aspectRatioText([ACADEMY])).toBe("1.37:1");
  });

  it("lists several ratios with the narrowest first, whatever order they came in", () => {
    expect(aspectRatioText([SCOPE, ACADEMY, FLAT])).toBe("1.37:1, 1.85:1, 2.39:1");
  });

  it("shows a ratio once when it is listed twice, or under two pages", () => {
    expect(aspectRatioText([FLAT, FLAT])).toBe("1.85:1");
    // 1.66:1 and 5:3 are two Wikidata pages for the one ratio.
    expect(aspectRatioText(["Q10397024", "Q30302686"])).toBe("1.66:1");
  });

  it("lists no more ratios than the cap", () => {
    const many = ["Q20970430", FOUR_BY_THREE, ACADEMY, "Q10397024", FLAT, TWO_TO_ONE, SCOPE];
    expect(many.length).toBeGreaterThan(FILM_ASPECT_RATIOS_SHOWN);
    expect(aspectRatioText(many).split(", ")).toHaveLength(FILM_ASPECT_RATIOS_SHOWN);
  });

  it("ignores a page that is not a ratio we know", () => {
    expect(aspectRatioText([SOMETHING_ELSE, FLAT])).toBe("1.85:1");
    expect(aspectRatioText([SOMETHING_ELSE])).toBe("");
    expect(aspectRatioText([])).toBe("");
    // Not a page id at all, and a name every object has.
    expect(aspectRatioText(["toString", "constructor"])).toBe("");
  });
});

describe("colourText", () => {
  it("says colour or black and white", () => {
    expect(colourText([COLOR])).toBe("Colour");
    expect(colourText([BLACK_AND_WHITE])).toBe("Black and white");
  });

  it("says both when a film has both, in either order", () => {
    expect(colourText([COLOR, BLACK_AND_WHITE])).toBe("Colour and black and white");
    expect(colourText([BLACK_AND_WHITE, COLOR])).toBe("Colour and black and white");
  });

  it("ignores a page that is neither", () => {
    expect(colourText([SOMETHING_ELSE])).toBe("");
    expect(colourText([SOMETHING_ELSE, BLACK_AND_WHITE])).toBe("Black and white");
    expect(colourText([])).toBe("");
  });
});

describe("toPictureFacts", () => {
  it("reads the aspect ratio and the color from a film's statements", () => {
    const film = { claims: { P2061: [statement(SCOPE), statement(FLAT)], P462: [statement(COLOR)], P31: [statement("Q11424")] } };
    expect(toPictureFacts(film)).toEqual({ aspectRatio: "1.85:1, 2.39:1", colour: "Colour" });
  });

  it("gives empty texts for a film with neither statement", () => {
    expect(toPictureFacts({ claims: {} })).toEqual({ aspectRatio: "", colour: "" });
    expect(toPictureFacts({ claims: { P2061: [], P462: [] } })).toEqual({ aspectRatio: "", colour: "" });
  });

  it("reads the one it has when the other is missing", () => {
    expect(toPictureFacts({ claims: { P462: [statement(BLACK_AND_WHITE)] } })).toEqual({
      aspectRatio: "",
      colour: "Black and white",
    });
  });

  it("leaves out a statement Wikidata marks as wrong", () => {
    const film = { claims: { P2061: [statement(SCOPE, "deprecated"), statement(FLAT, "preferred")] } };
    expect(toPictureFacts(film).aspectRatio).toBe("1.85:1");
  });

  it("skips a statement with no value or an odd shape, and keeps the rest", () => {
    const noValue = { rank: "normal", mainsnak: { snaktype: "somevalue" } };
    const amount = { rank: "normal", mainsnak: { datavalue: { value: { amount: "+2.39" } } } };
    const film = { claims: { P2061: [noValue, amount, "text", null, statement(FLAT)] } };
    expect(toPictureFacts(film).aspectRatio).toBe("1.85:1");
  });

  it("gives empty texts for anything that is not a film", () => {
    for (const odd of [null, undefined, "text", 7, [], {}, { claims: "none" }, { id: "Q1", missing: "" }]) {
      expect(toPictureFacts(odd)).toEqual({ aspectRatio: "", colour: "" });
    }
  });
});

describe("fetchFilmFacts", () => {
  it("asks for every film in one request, saying who we are, and gives the facts by id", async () => {
    const fetchMock = vi.fn<WikidataFetch>(async () =>
      Response.json({
        entities: {
          Q11: { claims: { P2061: [statement(SCOPE)], P462: [statement(COLOR)] } },
          Q12: { claims: {} },
        },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const facts = await fetchFilmFacts(["Q11", "Q12"]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [address, options] = fetchMock.mock.calls[0];
    const url = new URL(address);
    expect(url.origin + url.pathname).toBe("https://www.wikidata.org/w/api.php");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      action: "wbgetentities",
      ids: "Q11|Q12",
      props: "claims|sitelinks",
      sitefilter: "enwiki",
      format: "json",
    });
    expect(new Headers(options.headers).get("User-Agent")).toBe(WIKIDATA_USER_AGENT);

    expect(facts).toEqual(
      new Map([
        ["Q11", { aspectRatio: "2.39:1", colour: "Colour" }],
        ["Q12", { aspectRatio: "", colour: "" }],
      ]),
    );
  });

  it("never sends a malformed id, and sends a repeated id once", async () => {
    const fetchMock = vi.fn<WikidataFetch>(async () => Response.json({ entities: {} }));
    vi.stubGlobal("fetch", fetchMock);

    await fetchFilmFacts(["Q11", "", "Q1|Q2", "Q1&action=edit", "tt0050083", "Q11"]);

    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get("ids")).toBe("Q11");
  });

  it("asks for nothing when there is no usable id", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    expect(await fetchFilmFacts([])).toEqual(new Map());
    expect(await fetchFilmFacts(["nonsense"])).toEqual(new Map());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("leaves out a film Wikidata does not answer about, and ignores ones we did not ask for", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          entities: {
            Q11: { claims: { P462: [statement(BLACK_AND_WHITE)] } },
            Q99: { claims: { P462: [statement(COLOR)] } },
          },
        }),
      ),
    );

    const facts = await fetchFilmFacts(["Q11", "Q12"]);

    expect(facts).toEqual(new Map([["Q11", { aspectRatio: "", colour: "Black and white" }]]));
  });

  it("splits a long list over several requests, one after another", async () => {
    const fetchMock = vi.fn<WikidataFetch>(async () => Response.json({ entities: {} }));
    vi.stubGlobal("fetch", fetchMock);
    const ids = Array.from({ length: WIKIDATA_IDS_PER_REQUEST + 1 }, (_, index) => `Q${index + 1}`);

    await fetchFilmFacts(ids);

    const asked = fetchMock.mock.calls.map(([address]) => new URL(address).searchParams.get("ids")?.split("|").length);
    expect(asked).toEqual([WIKIDATA_IDS_PER_REQUEST, 1]);
  });

  it("gives null, and never throws, when Wikidata says no, cannot be reached, or sends something odd", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});

    vi.stubGlobal("fetch", vi.fn(async () => new Response("Too many requests", { status: 429 })));
    expect(await fetchFilmFacts(["Q11"])).toBeNull();

    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("fetch failed"))));
    expect(await fetchFilmFacts(["Q11"])).toBeNull();

    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>not JSON</html>")));
    expect(await fetchFilmFacts(["Q11"])).toBeNull();

    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: { code: "no-such-entity" } })));
    expect(await fetchFilmFacts(["Q11"])).toBeNull();
  });
});

describe("fetchFilmFacts recognition", () => {
  it("reads the awards and the registry year from the same answer, with no extra request", async () => {
    const year = (property: string, time: string) => ({ [property]: [{ datavalue: { value: { time } } }] });
    const film = {
      claims: {
        P462: [statement(COLOR)],
        // The Golden Bear, and "part of" the National Film Registry.
        P166: [{ ...statement("Q154590"), qualifiers: year("P585", "+1957-01-01T00:00:00Z") }],
        P361: [{ ...statement("Q823422"), qualifiers: year("P580", "+2007-00-00T00:00:00Z") }],
      },
    };
    const fetchMock = vi.fn<WikidataFetch>(async () => Response.json({ entities: { Q11: film } }));
    vi.stubGlobal("fetch", fetchMock);

    const facts = await fetchFilmFacts(["Q11"]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(facts?.get("Q11")).toEqual({
      aspectRatio: "",
      colour: "Colour",
      awards: { shown: [{ name: "Golden Bear", year: 1957, won: true }], moreWins: 0, moreNominations: 0 },
      registryYear: 2007,
    });
  });
});

describe("wikipediaTitleOf", () => {
  it("gives the title of the film's article on the English Wikipedia", () => {
    expect(wikipediaTitleOf({ claims: {}, sitelinks: { enwiki: { site: "enwiki", title: "Lady Bird (film)" } } })).toBe("Lady Bird (film)");
  });

  it("gives nothing for a film with no English article, or anything of another shape", () => {
    for (const film of [{ claims: {} }, { sitelinks: {} }, { sitelinks: { frwiki: { title: "Lady Bird" } } }, { sitelinks: { enwiki: { title: "" } } }, null, "x"]) {
      expect(wikipediaTitleOf(film)).toBeUndefined();
    }
  });
});

describe("fetchFilmFacts article", () => {
  it("reads the article's title from the same answer, with no extra request", async () => {
    const film = { claims: { P462: [statement(COLOR)] }, sitelinks: { enwiki: { title: "Rear Window" } } };
    const fetchMock = vi.fn<WikidataFetch>(async () => Response.json({ entities: { Q11: film, Q12: { claims: {} } } }));
    vi.stubGlobal("fetch", fetchMock);

    const facts = await fetchFilmFacts(["Q11", "Q12"]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(facts?.get("Q11")).toEqual({ aspectRatio: "", colour: "Colour", wikipediaTitle: "Rear Window" });
    expect(facts?.get("Q12")).not.toHaveProperty("wikipediaTitle");
  });
});
