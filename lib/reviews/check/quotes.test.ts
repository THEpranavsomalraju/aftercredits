import { describe, expect, it } from "vitest";
import { isBareScore, plain, quoteIsIn } from "./quotes";

const REVIEW = "The lighthouse scene near the end made me cry.\n\nBeautiful film — “truly” one of Aldo’s best…";

describe("a quote that is in the review", () => {
  it.each([
    ["the exact words", "lighthouse scene near the end"],
    ["the whole review", REVIEW],
    ["one word", "cry"],
    ["other capitals", "the Lighthouse Scene"],
    ["a line break where the review has a space, and the other way round", "made me\ncry. Beautiful   film"],
    ["straight marks for curved ones", "\"truly\" one of Aldo's best"],
    ["a hyphen for a dash", "film - “truly”"],
    ["three dots for the one-character ellipsis", "best..."],
    ["spaces at its ends", "  made me cry  "],
    ["quotation marks the model put around it", "\"made me cry\""],
  ])("%s", (_, quote) => {
    expect(quoteIsIn(REVIEW, quote)).toBe(true);
  });

  it("matches a character written as one code point or as a letter and an accent", () => {
    expect(quoteIsIn("Amélie est magnifique", "Ame\u0301lie")).toBe(true);
    expect(quoteIsIn("Ame\u0301lie est magnifique", "Amélie")).toBe(true);
  });

  it("matches full-width and half-width forms, and a no-break space", () => {
    expect(quoteIsIn("ＡＢＣ　最高の映画", "ABC 最高の映画")).toBe(true);
    expect(quoteIsIn("5\u00A0étoiles", "5 étoiles")).toBe(true);
  });

  it("matches an emoji with or without the mark that picks its drawing, and around a zero-width space", () => {
    expect(quoteIsIn("loved it ❤\uFE0F", "it ❤")).toBe(true);
    expect(quoteIsIn("the en\u200Bding", "the ending")).toBe(true);
  });

  it("matches words in scripts that have no capitals and no spaces", () => {
    expect(quoteIsIn("電車のシーンが本当に美しくて、涙が出ました。", "涙が出ました")).toBe(true);
    expect(quoteIsIn("لم أكمل الفيلم، أطفأته بعد نصف ساعة.", "لم أكمل الفيلم")).toBe(true);
  });
});

describe("a quote that is not in the review", () => {
  it.each([
    ["nothing", ""],
    ["only spaces", "  \n "],
    ["only a pair of quotation marks", "\"\""],
    ["a word that is not there", "masterpiece"],
    ["a corrected word", "lighthouse scenes near the end"],
    ["two pieces joined with dots", "The lighthouse scene ... Beautiful film"],
    ["two pieces joined with nothing", "The lighthouse scene Beautiful film"],
    ["a translation", "la escena del faro"],
    ["words in another order", "scene lighthouse"],
    ["the right words with more after them", "made me cry a lot"],
  ])("%s", (_, quote) => {
    expect(quoteIsIn(REVIEW, quote)).toBe(false);
  });

  it("is not found in an empty review", () => {
    expect(quoteIsIn("", "anything")).toBe(false);
    expect(quoteIsIn("", "")).toBe(false);
  });

  it("does not match across a joiner that makes one emoji of several", () => {
    // A family is three people joined. A quote of two people standing apart is not it.
    expect(quoteIsIn("👨\u200D👩\u200D👧", "👨👩")).toBe(false);
  });
});

describe("making a text plain", () => {
  it("is the same for texts that differ only in what is forgiven", () => {
    expect(plain("  “Hello”\u00A0—\tWORLD…\n")).toBe(plain("\"hello\" - world..."));
  });

  it("does not make a longer text of a short one", () => {
    expect(plain("a")).toBe("a");
  });
});

describe("a quote that is a score and nothing else", () => {
  it.each(["4/5", "10/10", "7.5", "3,5", "100%", "0/10", "-5/10", "★★★★", "★★½", "⭐⭐⭐⭐⭐", "****", "٥/١٠", "५/५", " 8 / 10 ", "４／５"])("is %s", (quote) => {
    expect(isBareScore(quote)).toBe(true);
  });

  it.each(["four stars", "5 étoiles", "nota 9", "B+", "1/10. Awful.", "10/10 would cry again", "😭😭😭", "❤️", "💯", "!!!", "...", "?", "", "W", "最高"])("is not %s", (quote) => {
    expect(isBareScore(quote)).toBe(false);
  });
});
