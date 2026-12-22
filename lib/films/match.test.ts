import { describe, expect, it } from "vitest";
import { SEARCH_MAX_CHARS, TYPO_ONE_EDIT_MIN_LETTERS, TYPO_TWO_EDITS_MIN_LETTERS } from "@/lib/config";
import { editsAllowed, filmMatcher, normalise, withinEdits } from "./match";

/** The tier a search gives a film, or null when it does not find it. */
function tier(search: string, title: string, director = "Nobody Atall"): number | null {
  return filmMatcher(search)({ title, director });
}

const finds = (search: string, title: string, director?: string) => tier(search, title, director) !== null;

describe("normalise", () => {
  it("lowers capitals and strips accents", () => {
    expect(normalise("Amélie")).toBe("amelie");
    expect(normalise("CLÉO de 5 à 7")).toBe("cleo de 5 a 7");
  });

  it("turns punctuation and repeated spaces into single spaces", () => {
    expect(normalise("Dr. Strangelove or: How I  Learned")).toBe("dr strangelove or how i learned");
    expect(normalise("  Spider-Man:   Homecoming! ")).toBe("spider man homecoming");
  });

  it("drops apostrophes without splitting the word", () => {
    expect(normalise("Rosemary's Baby")).toBe("rosemarys baby");
    expect(normalise("Rosemary’s Baby")).toBe("rosemarys baby");
  });

  it('reads "&" as "and"', () => {
    expect(normalise("Salt & Ash")).toBe("salt and ash");
    expect(normalise("Salt&Ash")).toBe("salt and ash");
  });

  it("keeps letters from other alphabets", () => {
    expect(normalise("東京物語")).toBe("東京物語");
  });

  it("is empty for nothing but punctuation or spaces", () => {
    expect(normalise("  ?! … ")).toBe("");
  });
});

describe("editsAllowed", () => {
  it("allows no typos in short words, one in medium words, and two in long ones", () => {
    expect(editsAllowed("x".repeat(TYPO_ONE_EDIT_MIN_LETTERS - 1))).toBe(0);
    expect(editsAllowed("x".repeat(TYPO_ONE_EDIT_MIN_LETTERS))).toBe(1);
    expect(editsAllowed("x".repeat(TYPO_TWO_EDITS_MIN_LETTERS - 1))).toBe(1);
    expect(editsAllowed("x".repeat(TYPO_TWO_EDITS_MIN_LETTERS))).toBe(2);
  });
});

describe("withinEdits", () => {
  it("counts a letter changed, added or removed as one edit", () => {
    expect(withinEdits("lantern", "lanturn", 1)).toBe(true);
    expect(withinEdits("lantern", "lanterns", 1)).toBe(true);
    expect(withinEdits("lantern", "lantrn", 1)).toBe(true);
    expect(withinEdits("lantern", "lanturns", 1)).toBe(false);
    expect(withinEdits("lantern", "lanturns", 2)).toBe(true);
  });

  it("counts two neighbouring letters swapped as one edit", () => {
    expect(withinEdits("runenr", "runner", 1)).toBe(true);
    expect(withinEdits("villenueve", "villeneuve", 1)).toBe(true);
  });

  it("needs the words to be the same when no edits are allowed", () => {
    expect(withinEdits("cat", "cat", 0)).toBe(true);
    expect(withinEdits("cat", "car", 0)).toBe(false);
  });

  it("says no when the lengths alone are too far apart", () => {
    expect(withinEdits("kite", "kitefliers", 2)).toBe(false);
  });

  it("handles empty words", () => {
    expect(withinEdits("", "", 0)).toBe(true);
    expect(withinEdits("", "ab", 2)).toBe(true);
    expect(withinEdits("ab", "", 1)).toBe(false);
  });
});

describe("filmMatcher", () => {
  it("finds a title typed without its accents", () => {
    expect(tier("amelie", "Amélie")).toBe(0);
    expect(tier("AMÉLIE", "Amelie")).toBe(0);
  });

  it("finds a title typed without its punctuation", () => {
    expect(tier("12 angry men", "12 Angry Men")).toBe(0);
    expect(tier("dr strangelove", "Dr. Strangelove or: How I Learned to Stop Worrying and Love the Bomb")).toBe(1);
    expect(tier("rosemarys baby", "Rosemary's Baby")).toBe(0);
    expect(tier("spider man", "Spider-Man")).toBe(0);
  });

  it("does not mind a leading article on either side", () => {
    expect(tier("shining", "The Shining")).toBe(0);
    expect(tier("the shining", "The Shining")).toBe(0);
    expect(tier("the lighthouse", "Lighthouse")).toBe(0);
    expect(tier("quiet orbit", "A Quiet Orbit")).toBe(0);
    expect(tier("an education", "Education")).toBe(0);
  });

  it("still finds films by a half-typed article", () => {
    expect(tier("the", "The Shining")).toBe(1);
    expect(tier("the sh", "The Shining")).toBe(1);
    expect(finds("the", "Paper Lanterns")).toBe(false);
  });

  it('treats "&" and "and" as the same', () => {
    expect(tier("salt and ash", "Salt & Ash")).toBe(0);
    expect(tier("salt & ash", "Salt and Ash")).toBe(0);
  });

  it("ranks exact, starts with, word starts with, and contains in that order", () => {
    expect(tier("alien", "Alien")).toBe(0);
    expect(tier("alien", "Aliens")).toBe(1);
    expect(tier("alien", "The Last Alien")).toBe(2);
    expect(tier("lien", "Alien")).toBe(3);
  });

  it("ranks a director below every plain title match, by the same four rules", () => {
    expect(tier("mira okafor", "Salt Road", "Mira Okafor")).toBe(4);
    expect(tier("mira", "Salt Road", "Mira Okafor")).toBe(5);
    expect(tier("okafor", "Salt Road", "Mira Okafor")).toBe(6);
    expect(tier("kafor", "Salt Road", "Mira Okafor")).toBe(7);
    // The title wins when both match.
    expect(tier("mira", "Mira", "Mira Okafor")).toBe(0);
  });

  it("forgives one wrong letter in a medium word and two in a long one", () => {
    expect(tier("lanturns", "Paper Lanterns")).toBe(8);
    expect(tier("papr lanterns", "Paper Lanterns")).toBe(8);
    expect(tier("hereditery", "Hereditary")).toBe(8);
    expect(tier("heredittery", "Hereditary")).toBe(8);
    expect(finds("herredittery", "Hereditary")).toBe(false);
    expect(finds("pepar", "Paper Lanterns")).toBe(false);
  });

  it("forgives two neighbouring letters swapped", () => {
    expect(tier("blade runenr", "Blade Runner")).toBe(8);
  });

  it("does not forgive typos in short words", () => {
    expect(finds("cat", "Car")).toBe(false);
    expect(finds("car", "Car")).toBe(true);
    expect(finds("teh shining", "The Shining")).toBe(false);
  });

  it("forgives typos in a director's name", () => {
    expect(tier("villenueve", "Dune", "Denis Villeneuve")).toBe(8);
    expect(tier("kurasawa", "Ran", "Akira Kurosawa")).toBe(8);
  });

  it("finds a title and a director typed together", () => {
    expect(tier("dune villeneuve", "Dune", "Denis Villeneuve")).toBe(8);
    expect(finds("dune kurosawa", "Dune", "Denis Villeneuve")).toBe(false);
  });

  it("needs every search word to match", () => {
    expect(finds("blade walker", "Blade Runner")).toBe(false);
  });

  it("finds nothing for an empty, blank, or punctuation-only search", () => {
    expect(finds("", "Alien")).toBe(false);
    expect(finds("   ", "Alien")).toBe(false);
    expect(finds("?!", "Alien")).toBe(false);
  });

  it("finds nothing for a search that is nowhere near", () => {
    expect(finds("zzzz", "Blade Runner", "Ridley Scott")).toBe(false);
  });

  it("copes with the longest search allowed", () => {
    expect(finds("z".repeat(SEARCH_MAX_CHARS), "Blade Runner")).toBe(false);
    expect(finds("blade runner ".repeat(8).slice(0, SEARCH_MAX_CHARS), "Blade Runner")).toBe(false);
    const longTitle = "night ".repeat(16).trim();
    expect(longTitle.length).toBeLessThanOrEqual(SEARCH_MAX_CHARS);
    expect(tier(longTitle, longTitle)).toBe(0);
  });
});
