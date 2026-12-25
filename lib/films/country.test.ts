import { describe, expect, it } from "vitest";
import { countryAfterFrom, countryCode, countryShown } from "./country";

// A country's code and the name a page says, from the names our database keeps. See lib/films/country.ts.

describe("countryCode", () => {
  it("gives the two-letter code of a name as TMDB writes it", () => {
    expect(countryCode("South Korea")).toBe("KR");
    expect(countryCode("Japan")).toBe("JP");
    expect(countryCode("Hong Kong SAR China")).toBe("HK");
    expect(countryCode("United Kingdom")).toBe("GB");
  });

  it("never gives a country the code of one that is gone, and gives none for a name it does not know", () => {
    expect(countryCode("Russia")).toBe("RU");
    expect(countryCode("Serbia")).toBe("RS");
    expect(countryCode("Germany")).toBe("DE");
    expect(countryCode("Soviet Union")).toBe("");
    expect(countryCode("Czechoslovakia")).toBe("");
    expect(countryCode("")).toBe("");
  });
});

describe("countryShown", () => {
  it("says the short name where there is one, and never initials", () => {
    expect(countryShown("Hong Kong SAR China")).toBe("Hong Kong");
    expect(countryShown("Palestinian Territories")).toBe("Palestine");
    expect(countryShown("United Kingdom")).toBe("United Kingdom");
    expect(countryShown("South Korea")).toBe("South Korea");
  });

  it("keeps a name it does not know as it is", () => {
    expect(countryShown("Soviet Union")).toBe("Soviet Union");
    expect(countryShown("Czech Republic")).toBe("Czech Republic");
  });
});

describe("countryAfterFrom", () => {
  it("puts “the” before the names that take it, and before no other", () => {
    expect(countryAfterFrom("United Kingdom")).toBe("the United Kingdom");
    expect(countryAfterFrom("Netherlands")).toBe("the Netherlands");
    expect(countryAfterFrom("Philippines")).toBe("the Philippines");
    expect(countryAfterFrom("Czech Republic")).toBe("the Czech Republic");
    expect(countryAfterFrom("Soviet Union")).toBe("the Soviet Union");
    expect(countryAfterFrom("United Arab Emirates")).toBe("the United Arab Emirates");
    expect(countryAfterFrom("South Korea")).toBe("South Korea");
    expect(countryAfterFrom("France")).toBe("France");
    expect(countryAfterFrom("Hong Kong")).toBe("Hong Kong");
    expect(countryAfterFrom("Ireland")).toBe("Ireland");
  });
});
