import { describe, expect, it } from "vitest";
import { CARD_FRONT_FINDINGS, CARD_LARGE_LOG_OVER_FILMS, CARD_MIN_FILMS, DEFAULT_ACCENT } from "@/lib/config";
import { buildCard } from "./card";
import { GREY, SILVER } from "./colour";
import { filmsFromLogs, type CardFilmFacts, type CardLog } from "./films";
import { filmAt, keyLines, layoutFront, lightOf, weightOf, type Measure } from "./layout";
import { openDecade, openInk, openMetrics, smallType } from "./open";
import { madeUpLog } from "./test-log";

// Text is about half as wide as it is tall, which is near enough to seat captions in a test.
const measure: Measure = (text) => text.length * 1.55;

const film = (id: string, more: Partial<CardFilmFacts> = {}): CardFilmFacts => ({
  id,
  title: `Film ${id}`,
  year: 1960,
  accent: "#b8322a",
  colour: "Colour",
  directors: [],
  cinematographers: [],
  countries: [],
  ...more,
});

const log = (filmId: string, more: Partial<CardLog> = {}): CardLog => ({
  filmId,
  rating: 4,
  watchedOn: "2026-01-10",
  rewatch: false,
  didNotFinish: false,
  onlyMe: false,
  loggedAt: "2026-01-10T20:00:00.000Z",
  changedAt: "2026-01-10T20:00:00.000Z",
  ...more,
});

/** Enough plain films for a card, so a test can add the few it is about. */
const filler = (count = CARD_MIN_FILMS) => ({
  films: Array.from({ length: count }, (_, n) => film(`pad-${n}`, { year: 1970 + n, title: `Padding ${n}` })),
  logs: Array.from({ length: count }, (_, n) => log(`pad-${n}`, { rating: 3 })),
});

describe("the films of a log", () => {
  it("makes one film of several viewings, with the newest rating and every viewing counted", () => {
    const [seen] = filmsFromLogs(
      [log("a", { rating: 3, watchedOn: "2020-05-01" }), log("a", { rating: 5, watchedOn: "2024-05-01" }), log("a", { rating: null, watchedOn: "2025-05-01" })],
      [film("a")],
      "owner",
    );
    expect(seen).toMatchObject({ rating: 5, views: 3, firstWatched: "2020-05-01", lastWatched: "2025-05-01" });
  });

  it("counts one more viewing when the first log is itself a rewatch", () => {
    const [seen] = filmsFromLogs([log("a", { rewatch: true })], [film("a")], "owner");
    expect(seen.views).toBe(2);
  });

  it("leaves out a viewing that was not finished, and a film with no release year", () => {
    const films = filmsFromLogs(
      [log("a", { didNotFinish: true }), log("b"), log("b", { didNotFinish: true, rating: 1 }), log("c")],
      [film("a"), film("b"), film("c", { year: null })],
      "owner",
    );
    expect(films.map((one) => [one.id, one.views, one.rating])).toEqual([["b", 1, 4]]);
  });

  it("reads black and white only from a film that is wholly so, and knows when it does not know", () => {
    const films = filmsFromLogs(
      [log("a"), log("b"), log("c"), log("d")],
      [film("a", { colour: "Black and white" }), film("b", { colour: "Colour and black and white" }), film("c", { colour: null }), film("d", { colour: "" })],
      "owner",
    );
    expect(films.map((one) => one.blackAndWhite)).toEqual([true, false, null, null]);
  });

  it("tells a poster with no colour from a poster that has not been read", () => {
    const films = filmsFromLogs([log("a"), log("b"), log("c")], [film("a", { accent: DEFAULT_ACCENT }), film("b", { accent: null }), film("c")], "owner");
    expect(films.map((one) => one.poster)).toEqual(["none", null, "#b8322a"]);
  });
});

describe("the picture a person can pass on", () => {
  const pad = filler();
  const films = [...pad.films, film("secret", { title: "Kept To Myself", year: 1931, directors: ["Only Mine"] }), film("both", { title: "Seen Twice", year: 1999 })];
  const logs = [
    ...pad.logs,
    log("secret", { onlyMe: true, rating: 5 }),
    log("both", { rating: 2, watchedOn: "2021-03-03" }),
    log("both", { onlyMe: true, rating: 5, watchedOn: "2025-03-03" }),
  ];

  it("counts a private log on the card the person sees", () => {
    const card = buildCard(filmsFromLogs(logs, films, "owner"), { displayName: "Ines Carvalho" });
    expect(card?.films.map((one) => one.title)).toContain("Kept To Myself");
    expect(card?.made).toBe("A print struck from 12 films.");
    expect(card?.films.find((one) => one.title === "Seen Twice")).toMatchObject({ rating: 5, views: 2 });
  });

  it("has nothing from a private log: not the film, not its rating, not a count that includes it", () => {
    const still = buildCard(filmsFromLogs(logs, films, "still"), { displayName: "Ines Carvalho" });
    expect(JSON.stringify(still)).not.toContain("Kept To Myself");
    expect(JSON.stringify(still)).not.toContain("Only Mine");
    expect(JSON.stringify(still)).not.toContain("1931");
    expect(still?.made).toBe("A print struck from 11 films.");
    // The film they logged both ways is there as the public log left it: once, at two stars.
    expect(still?.films.find((one) => one.title === "Seen Twice")).toMatchObject({ rating: 2, views: 1 });
  });

  it("is not made when what is public is too few films", () => {
    const mostlyPrivate = logs.map((one, n) => (n < 5 ? { ...one, onlyMe: true } : one));
    expect(buildCard(filmsFromLogs(mostlyPrivate, films, "owner"), { displayName: null })).not.toBeNull();
    expect(buildCard(filmsFromLogs(mostlyPrivate, films, "still"), { displayName: null })).toBeNull();
  });

  it("cannot carry who a film was seen with, because a viewing never has it", () => {
    const withCompany = { ...log("pad-0"), watchedWith: "Maya", where: "Prism Cinema" };
    const card = buildCard(filmsFromLogs([...logs, withCompany], films, "still"), { displayName: null });
    expect(JSON.stringify(card)).not.toMatch(/Maya|Prism/);
  });
});

describe("the card", () => {
  it("is not made below the minimum, and is made at it", () => {
    const pad = filler(CARD_MIN_FILMS);
    expect(buildCard(filmsFromLogs(pad.logs.slice(1), pad.films, "owner"), { displayName: null })).toBeNull();
    expect(buildCard(filmsFromLogs(pad.logs, pad.films, "owner"), { displayName: null })).not.toBeNull();
  });

  it("is the same card for the same log, whatever order the rows come in", () => {
    const { logs, films } = madeUpLog(300);
    const person = { displayName: "Dev Malhotra" };
    const once = buildCard(filmsFromLogs(logs, films, "owner"), person);
    const again = buildCard(filmsFromLogs([...logs].reverse(), [...films].reverse(), "owner"), person);
    expect(again).toEqual(once);
  });

  it("leads with the first name, and with “You” when there is none", () => {
    const pad = filler();
    const films = filmsFromLogs(pad.logs, pad.films, "owner");
    expect(buildCard(films, { displayName: "Ines Carvalho" })?.name).toBe("Ines on film");
    expect(buildCard(films, { displayName: null })?.name).toBe("You on film");
    expect(buildCard(films, { displayName: "  " })?.name).toBe("You on film");
  });

  it("puts the films in order of release", () => {
    const { logs, films } = madeUpLog(120);
    const years = buildCard(filmsFromLogs(logs, films, "owner"), { displayName: null })?.films.map((one) => one.year) ?? [];
    expect(years).toEqual([...years].sort((a, b) => a - b));
  });

  it("prints black and white in silver, a poster with no colour or not yet read in grey, and counts the unread", () => {
    const pad = filler();
    const films = [...pad.films, film("bw", { colour: "Black and white", year: 1941 }), film("grey", { accent: DEFAULT_ACCENT, year: 1942 }), film("unread", { accent: null, year: 1943 })];
    const card = buildCard(filmsFromLogs([...pad.logs, log("bw"), log("grey"), log("unread")], films, "owner"), { displayName: null });
    expect(card?.films.slice(0, 3).map((one) => one.colour)).toEqual([SILVER, GREY, GREY]);
    expect(card?.unread).toBe(1);
  });

  it("says when it was printed: the day the log last changed", () => {
    const pad = filler();
    const logs = [...pad.logs, log("pad-0", { changedAt: "2026-12-23T09:00:00.000Z", watchedOn: "2011-02-02" })];
    const card = buildCard(filmsFromLogs(logs, pad.films, "owner"), { displayName: "Ines Carvalho" });
    expect(card?.fields).toEqual([
      { name: "Logged", value: "2011 to 2026" },
      { name: "Printed", value: "23 Dec 2026" },
    ]);
    expect(card?.about).toBe("Ines Carvalho, logged 2 February 2011 to 10 January 2026.");
  });

  it("names the highest rated film, and the lowest only when it is clearly low", () => {
    const pad = filler();
    const films = [...pad.films, film("top", { title: "Tokyo Story", year: 1953 }), film("low", { title: "Forrest Gump", year: 1994 })];
    const logs = [...pad.logs, log("top", { rating: 5 }), log("low", { rating: 1.5 })];
    const card = buildCard(filmsFromLogs(logs, films, "owner"), { displayName: null });
    const texts = card?.captions.map((rule) => rule[0]?.text);
    expect(texts?.slice(0, 2)).toEqual(["Tokyo Story, 5 stars", "Forrest Gump, 1½ stars"]);

    const mild = buildCard(filmsFromLogs([...pad.logs, log("top", { rating: 5 }), log("low", { rating: 3 })], films, "owner"), { displayName: null });
    expect(mild?.captions[1]).toEqual([]);
  });
});

describe("the findings", () => {
  const pad = filler();
  const cardOf = (films: CardFilmFacts[], logs: CardLog[]) => buildCard(filmsFromLogs([...pad.logs, ...logs], [...pad.films, ...films], "owner"), { displayName: null });
  const facts = (card: ReturnType<typeof cardOf>) => card?.report.map((row) => row.fact) ?? [];

  it("names a director only with enough films and more than anyone else, with the films as proof", () => {
    const ozu = ["Late Spring", "Tokyo Story", "Good Morning"].map((title, n) => film(`ozu-${n}`, { title, directors: ["Yasujirō Ozu"], year: 1949 + n }));
    const card = cardOf(ozu, ozu.map((one, n) => log(one.id, { rating: 5 - n })));
    expect(card?.front[0]).toBe("Three films by Yasujirō Ozu, more than by anyone else.");
    expect(card?.report[0]).toEqual({ fact: "Yasujirō Ozu: three films, more than anyone else.", proof: "Late Spring, Tokyo Story, Good Morning" });

    const tied = [...ozu, ...[0, 1, 2].map((n) => film(`other-${n}`, { directors: ["Ana Reyes"] }))];
    expect(facts(cardOf(tied, tied.map((one) => log(one.id)))).join(" ")).not.toMatch(/more than anyone else/);
    expect(facts(cardOf(ozu.slice(1), ozu.slice(1).map((one) => log(one.id)))).join(" ")).not.toMatch(/Ozu/);
  });

  it("names a cinematographer only when they shot for more than one director", () => {
    const shot = (n: number, director: string) => film(`shot-${n}`, { title: `Shot ${n}`, cinematographers: ["Raoul Coutard"], directors: [director] });
    const across = [shot(0, "Jean-Luc Godard"), shot(1, "François Truffaut"), shot(2, "Jacques Demy")];
    expect(facts(cardOf(across, across.map((one) => log(one.id))))).toContain("Raoul Coutard: three films, for three directors.");
    const forOne = [0, 1, 2].map((n) => shot(n, "Jean-Luc Godard"));
    expect(facts(cardOf(forOne, forOne.map((one) => log(one.id)))).join(" ")).not.toMatch(/Coutard/);
  });

  it("counts black and white among the films whose colour is known, and says so when that is not all of them", () => {
    const silver = [0, 1, 2, 3].map((n) => film(`bw-${n}`, { title: `Silver ${n}`, colour: "Black and white", year: 1940 + n }));
    const all = cardOf(silver, silver.map((one) => log(one.id)));
    expect(facts(all)).toContain("29% in black and white: 4 of 14.");

    const unknown = film("unknown", { colour: null });
    const some = cardOf([...silver, unknown], [...silver, unknown].map((one) => log(one.id)));
    expect(some?.report.find((row) => row.fact.includes("black and white"))).toEqual({
      fact: "29% in black and white: 4 of 14.",
      proof: "Counted among the 14 films whose colour is known.",
    });
  });

  it("names a decade only when it has more films than any other", () => {
    const fifties = [0, 1, 2].map((n) => film(`fifties-${n}`, { year: 1950 + n }));
    // The padding is one film a year from 1970, so the 1970s have ten: more than the three from the 1950s.
    expect(facts(cardOf(fifties, fifties.map((one) => log(one.id))))).toContain("The 1970s: 10 films, more than any other decade.");
    const level = Array.from({ length: 10 }, (_, n) => film(`level-${n}`, { year: 1950 + n }));
    expect(facts(cardOf(level, level.map((one) => log(one.id)))).join(" ")).not.toMatch(/decade/);
  });

  it("counts films seen again, and names the one seen most only when one is", () => {
    const loved = film("loved", { title: "In the Mood for Love", year: 2000 });
    const once = cardOf([loved], [log("loved"), log("loved"), log("loved"), log("pad-0")]);
    expect(facts(once)).toContain("Seen again: 2. Most: In the Mood for Love, three times.");
    const level = cardOf([loved], [log("loved"), log("loved"), log("pad-0")]);
    expect(level?.report.find((row) => row.fact.startsWith("Seen again"))).toEqual({ fact: "Seen again: 2.", proof: "Padding 0, In the Mood for Love" });
    expect(facts(cardOf([loved], [log("loved"), log("loved")]))).toContain("Seen again: In the Mood for Love, twice.");
  });

  it("gives the ratings with their chart, and the commonest only when one is", () => {
    const card = cardOf([], []);
    expect(card?.report.at(-1)).toEqual({ fact: "Ratings, half a star to five. Most often 3 stars.", proof: "", chart: [0, 0, 0, 0, 0, 10, 0, 0, 0, 0] });
  });

  it("puts at most a few sentences on the front, and every finding on the back", () => {
    const { logs, films } = madeUpLog(600);
    const card = buildCard(filmsFromLogs(logs, films, "owner"), { displayName: null });
    expect(card?.front.length).toBe(CARD_FRONT_FINDINGS);
    expect(card?.report.length).toBeGreaterThan(CARD_FRONT_FINDINGS);
    // No finding says why, or measures the person against anyone.
    expect(JSON.stringify(card?.report)).not.toMatch(/because|average|most people|than others|type/i);
  });

  it("finds nothing about how they watch yet", () => {
    const card = cardOf([], []);
    expect(JSON.stringify(card)).not.toMatch(/cinema|at home/i);
  });
});

describe("laying the card out", () => {
  const cardOf = (count: number) => {
    const { logs, films } = madeUpLog(count);
    const card = buildCard(filmsFromLogs(logs, films, "owner"), { displayName: "Ines Carvalho" });
    if (!card) throw new Error("no card");
    return card;
  };

  it("gives every film a box inside the strip, in order, with a fixed gap between decades", () => {
    const card = cardOf(180);
    const layout = layoutFront(card, measure);
    expect(layout.large).toBe(false);
    expect(layout.boxes).toHaveLength(card.films.length);
    const last = layout.boxes.at(-1)!;
    expect(layout.boxes[0].x).toBeCloseTo(layout.frame.x);
    expect(last.x + last.w).toBeCloseTo(layout.frame.x + layout.frame.w);
    layout.boxes.forEach((box, n) => {
      if (n === 0) return;
      const before = layout.boxes[n - 1];
      const sameDecade = Math.floor(card.films[n].year / 10) === Math.floor(card.films[n - 1].year / 10);
      expect(box.x - (before.x + before.w)).toBeCloseTo(sameDecade ? 0 : 1);
    });
    expect(layout.units.reduce((sum, unit) => sum + unit.count, 0)).toBe(card.films.length);
  });

  it("makes a higher rating wider and brighter", () => {
    expect(weightOf(5)).toBeGreaterThan(weightOf(3));
    expect(lightOf(5)).toBeGreaterThan(lightOf(3));
    expect(lightOf(0.5)).toBeGreaterThan(0);
  });

  it("turns a large log into a faint ground with separate bright lines, each one a top-rated or named film", () => {
    const card = cardOf(CARD_LARGE_LOG_OVER_FILMS + 400);
    const layout = layoutFront(card, measure);
    expect(layout.large).toBe(true);
    expect(layout.bright.length).toBeGreaterThan(3);
    const named = card.captions.flat().map((offer) => offer.film);
    for (const bright of layout.bright) expect(card.films[bright.film].rating === 5 || named.includes(bright.film)).toBe(true);
    const centres = layout.bright.map((bright) => bright.centre).sort((a, b) => a - b);
    centres.forEach((centre, n) => n > 0 && expect(centre - centres[n - 1]).toBeGreaterThan(0.9));
    expect(keyLines(card, layout).join(" ")).toMatch(/Bright bands: \d+ of the highest rated/);
  });

  it("finds the film under a point: the nearest line, or a bright line the point is on", () => {
    const card = cardOf(180);
    const layout = layoutFront(card, measure);
    layout.boxes.forEach((box, n) => expect(filmAt(layout, box.x + box.w / 2)).toBe(n));
    expect(filmAt(layout, 0)).toBe(0);
    expect(filmAt(layout, 100)).toBe(card.films.length - 1);

    const big = cardOf(900);
    const bigLayout = layoutFront(big, measure);
    for (const bright of bigLayout.bright) expect(filmAt(bigLayout, bright.centre)).toBe(bright.film);
  });

  it("lays out and reads a log of 3,000 films quickly enough to stay smooth", () => {
    const { logs, films } = madeUpLog(3000);
    const started = performance.now();
    const card = buildCard(filmsFromLogs(logs, films, "owner"), { displayName: null })!;
    const layout = layoutFront(card, measure);
    const built = performance.now() - started;
    expect(card.films).toHaveLength(3000);
    expect(built).toBeLessThan(1500);

    // One reading for each pixel of a drag across a wide screen, well inside one frame each.
    const dragStarted = performance.now();
    for (let x = 0; x < 2000; x++) filmAt(layout, 5 + (90 * x) / 2000);
    expect((performance.now() - dragStarted) / 2000).toBeLessThan(0.5);
  });

  it("opens a decade as lines of one width with one gap, every title readable, the rating as a figure", () => {
    const card = cardOf(300);
    const layout = layoutFront(card, measure);
    const unit = layout.units.findIndex((one) => one.count === Math.max(...layout.units.map((each) => each.count)));
    const metrics = openMetrics(540);
    const open = openDecade(card, layout, unit, metrics);
    expect(open.lines).toHaveLength(layout.units[unit].count);
    for (const line of open.lines) expect(line.contrast).toBeGreaterThanOrEqual(4.5);
    // One decade: every line starts one slot and one gap after the one before, whatever its rating or its year.
    open.lines.forEach((line, n) => expect(line.left).toBeCloseTo(n * (metrics.slot + metrics.gap), 6));
    expect(open.lines.every((line) => !line.first)).toBe(true);
    expect(open.width).toBeCloseTo(open.lines.length * (metrics.slot + metrics.gap) - metrics.gap, 6);
    expect(open.jumps.length).toBeGreaterThan(1);
    for (const line of open.lines) {
      const rating = card.films[line.film].rating;
      expect(line.figure).toBe(rating === null ? "–" : Number.isInteger(rating) ? String(rating) : `${Math.floor(rating) || ""}½`);
    }
    // A brighter line is a higher rating: it is the only thing that tells them apart.
    const lightOfRating = (rating: number) => open.lines.find((line) => card.films[line.film].rating === rating && card.films[line.film].colour !== GREY)?.light ?? 0;
    expect(lightOfRating(5)).toBeGreaterThan(lightOfRating(3));
  });

  it("lays three films out as it lays thirty: the same width, gap and start", () => {
    const few = cardOf(12);
    const fewLayout = layoutFront(few, measure);
    const many = cardOf(300);
    const manyLayout = layoutFront(many, measure);
    const metrics = openMetrics(540);
    const small = openDecade(few, fewLayout, 0, metrics);
    const big = openDecade(many, manyLayout, manyLayout.units.findIndex((one) => one.count >= 30), metrics);
    expect(small.slot).toBe(big.slot);
    expect(small.gap).toBe(big.gap);
    expect(small.lines[0].left).toBe(0);
    expect(big.lines[0].left).toBe(0);
    expect(small.box).toEqual(big.box);
  });

  it("keeps decades that open together apart, each its own block after a wider gap", () => {
    const card = cardOf(300);
    const layout = layoutFront(card, measure);
    const metrics = openMetrics(540);
    const grouped = layout.units.map((_, unit) => openDecade(card, layout, unit, metrics)).find((open) => open.lines.some((line) => line.first));
    // The made-up log of 300 has narrow decades at its ends, which are named and opened together.
    expect(grouped).toBeDefined();
    const at = grouped!.lines.findIndex((line) => line.first);
    expect(grouped!.lines[at].left - grouped!.lines[at - 1].left).toBeCloseTo(metrics.slot + metrics.between, 6);
    expect(metrics.between).toBeGreaterThan(metrics.gap);
  });

  it("sizes an opened decade for the card it is on: a phone's lines are narrower, and small type is never under 12 pixels", () => {
    // Sizes come back in hundredths of the card's width, so they are turned back into pixels here.
    const px = (cardWidth: number, value: number) => (value * cardWidth) / 100;
    expect(px(358, openMetrics(358).slot)).toBeCloseTo(27, 6);
    expect(px(358, openMetrics(358).gap)).toBeCloseTo(2, 6);
    expect(px(540, openMetrics(540).slot)).toBeCloseTo(32, 6);
    expect(px(540, openMetrics(540).gap)).toBeCloseTo(3, 6);
    expect(px(700, openMetrics(700).slot)).toBeCloseTo(40, 6);
    expect(smallType(540)).toBe(3.1);
    expect(px(358, smallType(358))).toBeCloseTo(12, 6);
    expect(px(280, smallType(280))).toBeCloseTo(12, 6);
  });

  it("lights every title so it reads", () => {
    // The darkest and the palest line there could be both carry a title that reads.
    for (const colour of [SILVER, GREY, "#101010", "#ffffff", "#7a2238"]) {
      for (const rating of [null, 0.5, 2.5, 5]) expect(openInk(colour, rating).contrast).toBeGreaterThanOrEqual(4.5);
    }
  });
});
