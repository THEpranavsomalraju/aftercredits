import { describe, expect, it } from "vitest";
import { cutBiography, isLatinText, lifeLine, personFacts, workLine } from "./person-facts";

const nobody = { born: null, died: null, birthplace: "" };

describe("lifeLine", () => {
  it("says the year and the place a living person was born", () => {
    expect(lifeLine({ born: "1940-04-25", died: null, birthplace: "New York City, New York, USA" })).toBe(
      "Born 1940 in New York City, New York, USA.",
    );
  });

  it("gives the two years of a person who died, joined with a dash", () => {
    expect(lifeLine({ born: "1924-04-03", died: "2004-07-01", birthplace: "Omaha, Nebraska, USA" })).toBe("1924–2004, born in Omaha, Nebraska, USA.");
    expect(lifeLine({ born: "1924-04-03", died: "2004-07-01", birthplace: "" })).toBe("1924–2004.");
  });

  it("leaves out the place when TMDB has none", () => {
    expect(lifeLine({ born: "1940-04-25", died: null, birthplace: "  " })).toBe("Born 1940.");
  });

  it("copes with no birthday: the place alone, the death alone, or both", () => {
    expect(lifeLine({ born: null, died: null, birthplace: "Pécs, Hungary" })).toBe("Born in Pécs, Hungary.");
    expect(lifeLine({ born: null, died: "1998-09-06", birthplace: "" })).toBe("Died 1998.");
    expect(lifeLine({ born: null, died: "1998-09-06", birthplace: "Pécs, Hungary" })).toBe("Born in Pécs, Hungary, died 1998.");
  });

  it("says nothing when TMDB says nothing, or sends a day that is not one", () => {
    expect(lifeLine(nobody)).toBe("");
    expect(lifeLine({ born: "1940", died: "soon", birthplace: "" })).toBe("");
  });
});

describe("workLine", () => {
  it("counts the films in the job on screen, from the first year to the last", () => {
    expect(workLine({ role: "acting", total: 58, years: { first: 1969, last: 2023 }, shown: 58 })).toBe("Acted in 58 films, 1969 to 2023.");
  });

  it("names every job the way the page already does", () => {
    const some = { total: 3, years: { first: 2001, last: 2010 }, shown: 3 };
    expect(workLine({ role: "director", ...some })).toBe("Directed 3 films, 2001 to 2010.");
    expect(workLine({ role: "writing", ...some })).toBe("Wrote 3 films, 2001 to 2010.");
    expect(workLine({ role: "cinematography", ...some })).toBe("Cinematography on 3 films, 2001 to 2010.");
    expect(workLine({ role: "editing", ...some })).toBe("Edited 3 films, 2001 to 2010.");
    expect(workLine({ role: "music", ...some })).toBe("Music for 3 films, 2001 to 2010.");
  });

  it("gives one year for one film, and for several films from the same year", () => {
    expect(workLine({ role: "director", total: 1, years: { first: 1994, last: 1994 }, shown: 1 })).toBe("Directed 1 film, 1994.");
    expect(workLine({ role: "editing", total: 2, years: { first: 2011, last: 2011 }, shown: 2 })).toBe("Edited 2 films, 2011.");
  });

  it("says which films are shown when there are more than the page holds", () => {
    const many = { total: 72, years: { first: 1969, last: 2023 }, shown: 60 };
    expect(workLine({ role: "acting", ...many })).toBe("Acted in 72 films, 1969 to 2023. The best known 60 are shown.");
    expect(workLine({ role: "director", ...many })).toBe("Directed 72 films, 1969 to 2023. The newest 60 are shown.");
  });

  it("says so when the job has films to come and none out yet", () => {
    expect(workLine({ role: "director", total: 0, shown: 0 })).toBe("No films out yet.");
  });

  it("leaves the years out when there are none to give", () => {
    expect(workLine({ role: "director", total: 2, shown: 2 })).toBe("Directed 2 films.");
  });
});

describe("personFacts", () => {
  it("puts the life before the films", () => {
    const actor = { born: "1940-04-25", died: null, birthplace: "New York City", role: "acting" as const, total: 58, years: { first: 1969, last: 2023 }, shown: 58 };
    expect(personFacts(actor)).toBe("Born 1940 in New York City. Acted in 58 films, 1969 to 2023.");
  });

  it("is only the films for a person TMDB knows nothing else about", () => {
    expect(personFacts({ ...nobody, role: "acting", total: 3, years: { first: 1994, last: 2011 }, shown: 3 })).toBe("Acted in 3 films, 1994 to 2011.");
  });
});

describe("cutBiography", () => {
  const first = "Ann Lens is a French cinematographer.";
  const second = " She shot her first film in 1994.";
  const third = " Her later work is mostly in black and white.";

  it("does not cut a biography that fits, and trims the space around it", () => {
    expect(cutBiography(`  ${first}\n`, 280)).toEqual({ start: first, rest: "", midSentence: false });
    expect(cutBiography(first, first.length)).toEqual({ start: first, rest: "", midSentence: false });
  });

  it("cuts at the last end of a sentence inside the limit", () => {
    const limit = (first + second).length + 10;
    expect(cutBiography(first + second + third, limit)).toEqual({ start: first + second, rest: third, midSentence: false });
  });

  it("keeps every character: the start and the rest together are the whole biography", () => {
    const whole = `${first}\n\n${second.trim()}${third}`;
    const { start, rest } = cutBiography(whole, 50);
    expect(start + rest).toBe(whole);
    expect(start).toBe(first);
  });

  it("never cuts in the middle of a word: a first sentence longer than the limit is cut at a word, to be shown with an ellipsis", () => {
    const long = "Ann Lens is a French cinematographer whose first film was shot in 1994. She lives in Lyon.";
    const cut = cutBiography(long, 30);
    expect(cut).toEqual({ start: "Ann Lens is a French", rest: long.slice("Ann Lens is a French".length), midSentence: true });
    // The limit falls exactly at the end of a word.
    expect(cutBiography(long, "Ann Lens is a French".length).start).toBe("Ann Lens is a French");
  });

  it("does not take the full stop of an initial or a short form for the end of a sentence", () => {
    const text = "Richard S. Castellano was an American actor. He worked with Dr. Ruth on a later film, and with others.";
    expect(cutBiography(text, 60).start).toBe("Richard S. Castellano was an American actor.");
    expect(cutBiography(text, 20)).toMatchObject({ start: "Richard S.", midSentence: true });
  });

  it("counts a question mark, an exclamation mark, and a closing quotation mark or bracket as the end", () => {
    const text = "She asked “why not?” He said no! (It was 1994.) Then they made the film anyway, over many months.";
    expect(cutBiography(text, 22).start).toBe("She asked “why not?”");
    expect(cutBiography(text, 34).start).toBe("She asked “why not?” He said no!");
    expect(cutBiography(text, 50).start).toBe("She asked “why not?” He said no! (It was 1994.)");
  });

  it("cuts one word longer than the limit at the limit, having nowhere better", () => {
    expect(cutBiography("a".repeat(40), 10)).toEqual({ start: "a".repeat(10), rest: "a".repeat(30), midSentence: true });
  });
});

describe("isLatinText", () => {
  it("takes a text in the Latin alphabet, accents and a few words in another script included", () => {
    expect(isLatinText("Akira Kurosawa (黒澤 明) was a Japanese filmmaker and painter.", 0.8)).toBe(true);
    expect(isLatinText("Béla Tarr était un réalisateur hongrois.", 0.8)).toBe(true);
  });

  it("refuses a text mostly in another script, and one with no letters", () => {
    expect(isLatinText("黒澤 明は、日本の映画監督、脚本家。", 0.8)).toBe(false);
    expect(isLatinText("Акира Куросава — японский кинорежиссёр.", 0.8)).toBe(false);
    expect(isLatinText("", 0.8)).toBe(false);
    expect(isLatinText("1910–1998", 0.8)).toBe(false);
  });
});
